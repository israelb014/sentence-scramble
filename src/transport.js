// Realtime transport for rooms.
// Production: Supabase Realtime Broadcast + Presence on channel "scramble-{CODE}" (no tables).
// ?transport=local → BroadcastChannel transport with the same interface (same browser, for tests).
import { report } from './support.js';

// Shared Supabase project super-ramla-lod. The publishable key is public by design.
const SUPABASE_URL = 'https://qyrbslobnelwdipguihs.supabase.co';
const SUPABASE_KEY = 'sb_publishable_8RobbG3zeN8jSGCWHEwDYA_sKfcQ6km';

export function createTransport(code, meta) {
  const q = new URLSearchParams(location.search);
  if (q.get('transport') === 'local' || sessionStorage.getItem('ss-transport') === 'local') {
    sessionStorage.setItem('ss-transport', 'local');
    return new LocalTransport(code, meta);
  }
  return new SupaTransport(code, meta);
}

class Base {
  constructor(code, meta) { this.code = code; this.meta = meta; this.msgCbs = []; this.presCbs = []; }
  onMessage(cb) { this.msgCbs.push(cb); }
  onPresence(cb) { this.presCbs.push(cb); }
  _msg(m) { for (const cb of this.msgCbs) try { cb(m); } catch (e) { report(e); } }
  _pres() { const l = this.presence(); for (const cb of this.presCbs) try { cb(l); } catch (e) { report(e); } }
}

let clientPromise = null;
async function client() {
  if (!clientPromise) clientPromise = import('@supabase/supabase-js').then(({ createClient }) => createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 20 }, heartbeatIntervalMs: 15000 },
  }));
  return clientPromise;
}

class SupaTransport extends Base {
  async connect() {
    this.client = await client();
    this.ch = this.client.channel(`scramble-${this.code}`, {
      config: { broadcast: { self: false, ack: false }, presence: { key: this.meta.id } },
    });
    this.ch.on('broadcast', { event: 'm' }, ({ payload }) => this._msg(payload));
    this.ch.on('presence', { event: 'sync' }, () => this._pres());
    await new Promise((resolve, reject) => {
      let first = true;
      const to = setTimeout(() => { if (first) { first = false; reject(new Error('timeout')); } }, 15000);
      this.ch.subscribe(async (status, err) => {
        if (status === 'SUBSCRIBED') {
          await this.ch.track(this.meta).catch(() => {});
          if (first) { first = false; clearTimeout(to); resolve(); }
        } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && first) {
          first = false; clearTimeout(to); reject(err || new Error(status));
        }
      });
    });
  }
  send(type, payload = {}) { this.ch?.send({ type: 'broadcast', event: 'm', payload: { type, from: this.meta.id, ...payload } }); }
  track(meta) { this.meta = meta; return this.ch?.track(meta); }
  presence() {
    const st = this.ch?.presenceState() || {};
    return Object.values(st).map((a) => a[a.length - 1]).filter((m) => m && m.id);
  }
  async close() {
    try { await this.ch?.untrack(); } catch {}
    try { await this.client?.removeChannel(this.ch); } catch {}
    this.ch = null;
  }
}

class LocalTransport extends Base {
  async connect() {
    this.bc = new BroadcastChannel(`ss-room-${this.code}`);
    this.peers = new Map();
    this.bc.onmessage = (e) => {
      const m = e.data;
      if (!m || m.from === this.meta.id) return;
      if (m.type === '__hb') {
        const had = this.peers.has(m.from);
        this.peers.set(m.from, { meta: m.meta, seen: Date.now() });
        if (!had || JSON.stringify(had && m.meta) !== JSON.stringify(m.meta)) this._pres();
        if (m.ask) this._hb(false);
      } else if (m.type === '__bye') { if (this.peers.delete(m.from)) this._pres(); }
      else this._msg(m);
    };
    this.timer = setInterval(() => {
      this._hb(false);
      const now = Date.now(); let ch = false;
      for (const [id, p] of this.peers) if (now - p.seen > 3500) { this.peers.delete(id); ch = true; }
      if (ch) this._pres();
    }, 1000);
    this._hb(true);
    await new Promise((r) => setTimeout(r, 400));
    this._bye = () => this.bc?.postMessage({ type: '__bye', from: this.meta.id });
    window.addEventListener('pagehide', this._bye);
    this._pres();
  }
  _hb(ask) { this.bc?.postMessage({ type: '__hb', from: this.meta.id, meta: this.meta, ask }); }
  send(type, payload = {}) { this.bc?.postMessage({ type, from: this.meta.id, ...payload }); }
  track(meta) { this.meta = meta; this._hb(false); this._pres(); }
  presence() { return [this.meta, ...[...this.peers.values()].map((p) => p.meta)]; }
  async close() {
    clearInterval(this.timer); this._bye?.();
    window.removeEventListener('pagehide', this._bye);
    this.bc?.close(); this.bc = null;
  }
}
