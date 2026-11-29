(function () {
  if (typeof window.claude !== 'undefined') return;           // inside claude.ai the built-in room is used instead
  var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  function join(name) {
    return new Promise(function (resolve, reject) {
      var ws, me = null, peers = new Map(), hs = [], presence = {}, connected = false, joined = false, closed = false;
      var sendTimer = 0, notifyQ = 0, ch = { joined: [], left: [], updated: [] };
      function wrap(id, p) { return Object.freeze({ peer: id, by: null, isMe: id === me, sameTab: id === me, kind: 'viewer', guest: false, presence: p, updatedAt: Date.now() }); }
      function snap() { var a = []; peers.forEach(function (p, id) { a.push(wrap(id, p)); }); return a; }
      function notify(kind, id) {
        ch[kind].push(id);
        if (notifyQ) return;
        notifyQ = requestAnimationFrame(function () {
          notifyQ = 0;
          var s = snap(), c = {
            peers: s,
            joined: s.filter(function (x) { return ch.joined.indexOf(x.peer) >= 0; }),
            updated: s.filter(function (x) { return ch.updated.indexOf(x.peer) >= 0; }),
            left: ch.left.map(function (id) { return wrap(id, {}); })
          };
          ch = { joined: [], left: [], updated: [] };
          hs.slice().forEach(function (h) { try { h(c); } catch (e) { console.error(e); } });
        });
      }
      function flush() {
        sendTimer = 0;
        if (connected && ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'pres', p: presence }));
      }
      function connect() {
        ws = new WebSocket(proto + '//' + location.host);
        ws.onopen = function () { ws.send(JSON.stringify({ t: 'join', room: name })); };
        ws.onmessage = function (e) {
          var m; try { m = JSON.parse(e.data); } catch (x) { return; }
          if (m.t === 'hello') {
            me = m.id; peers = new Map();
            Object.keys(m.peers || {}).forEach(function (id) { peers.set(id, m.peers[id]); });
            peers.set(me, Object.freeze(Object.assign({}, presence)));
            connected = true;
            if (!joined) { joined = true; resolve(api); } else notify('updated', me);
            if (Object.keys(presence).length) flush();
          } else if (m.t === 'pres' && m.id !== me) {
            var had = peers.has(m.id); peers.set(m.id, m.p || {}); notify(had ? 'updated' : 'joined', m.id);
          } else if (m.t === 'left') {
            if (peers.delete(m.id)) notify('left', m.id);
          } else if (m.t === 'full') {
            reject({ code: 'limit_reached' });
          }
        };
        ws.onclose = function () {
          connected = false;
          if (!joined) reject({ code: 'upstream_error' });
          else if (!closed) setTimeout(connect, 1500);
        };
        ws.onerror = function () {};
      }
      var api = {
        name: name,
        peers: snap,
        onPeers: function (h) { hs.push(h); return function () { hs = hs.filter(function (x) { return x !== h; }); }; },
        presence: function (patch) {
          Object.keys(patch).forEach(function (k) { if (patch[k] === null) delete presence[k]; else presence[k] = patch[k]; });
          if (me) peers.set(me, Object.freeze(Object.assign({}, presence)));
          if (!sendTimer) sendTimer = setTimeout(flush, 33);
          return Promise.resolve();
        },
        connected: function () { return connected; },
        leave: function () { closed = true; try { ws.close(); } catch (e) {} return Promise.resolve(); }
      };
      connect();
    });
  }
  window.claude = { use: function (n) { return Promise.resolve(n === 'room' ? { join: join } : null); } };
})();
