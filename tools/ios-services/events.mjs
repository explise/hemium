// Local BiDi subscriptions for XCUITest monitor and media events. Subscription
// IDs belong to the requesting socket. Producers see the union of subscribers.
export async function attachEvents(driver, load) {
  const {WebSocketServer, WebSocket} = await load('npm:ws');
  const path = '/session/' + driver.sessionId;
  const server = new WebSocketServer({noServer: true, maxPayload: 1 << 20});
  const clients = new Map();
  const refresh = () => {
    const all = new Map();
    for (const {bidiEventSubs} of clients.values()) {
      for (const [name, contexts] of Object.entries(bidiEventSubs)) {
        if (!all.has(name)) all.set(name, new Set());
        for (const context of contexts) all.get(name).add(context);
      }
    }
    driver.bidiEventSubs = Object.fromEntries(Array.from(all, ([name, set]) => [name, [...set]]));
  };
  const send = (socket, data) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 8 * 1024 * 1024) return socket.close(1013);
    socket.send(JSON.stringify(data));
  };
  const emit = ({method, params}) => {
    for (const [socket, {bidiEventSubs: subs}] of clients) {
      const accepts = [method, method.split('.')[0]].some(
        (key) => Object.hasOwn(subs, key) && subs[key].some((id) => !id || id === params?.context),
      );
      if (accepts) send(socket, {type: 'event', method, params});
    }
  };
  server.on('connection', (socket) => {
    const state = {bidiEventSubs: {}};
    clients.set(socket, state);
    socket.on('error', () => socket.terminate());
    socket.once('close', () => {
      clients.delete(socket);
      refresh();
    });
    socket.on('message', async (buffer) => {
      let id = null;
      try {
        const req = JSON.parse(buffer.toString());
        if (!Number.isSafeInteger(req.id) || req.id < 0) throw Error('Invalid command id');
        id = req.id;
        const p = req.params ?? {};
        let result;
        switch (req.method) {
          case 'session.status':
            result = {ready: false, message: 'Session active'};
            break;
          case 'session.subscribe':
            result = await driver.bidiSubscribe.call(state, p.events, p.contexts, p.userContexts);
            break;
          case 'session.unsubscribe':
            result = await driver.bidiUnsubscribe.call(state, p.events, p.contexts, p.subscriptions);
            break;
          default:
            return send(socket, {
              type: 'error',
              id,
              error: 'unknown command',
              message: 'Unsupported device BiDi command',
            });
        }
        refresh();
        send(socket, {type: 'success', id, result: result ?? {}});
      } catch (error) {
        send(socket, {type: 'error', id, error: 'invalid argument', message: error.message});
      }
    });
  });
  await driver.server.addWebSocketHandler(path, server);
  driver.eventEmitter.on('bidiEvent', emit);
  return async () => {
    driver.eventEmitter.off('bidiEvent', emit);
    for (const socket of clients.keys()) socket.terminate();
    await driver.server.removeWebSocketHandler(path);
  };
}
