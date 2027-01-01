// Adapted from appium-xcuitest-driver 13.17.10 (Apache-2.0). See NOTICE.
const COLOR_CODE_PATTERN = /\u001b\[(\d+(;\d+)*)?m/g;
const GET_SERVER_LOGS_FEATURE = 'get_server_logs';

const LOG_NAMES_TO_CAPABILITY_NAMES_MAP = {
  safariConsole: 'showSafariConsoleLog',
  safariNetwork: 'showSafariNetworkLog',
  enablePerformanceLogging: 'enablePerformanceLogging',
};

const SUPPORTED_LOG_TYPES = {
  syslog: {
    description: 'System Logs - Device logs for iOS applications on real devices and simulators',
  },
  crashlog: {
    description: 'Crash Logs - Crash reports for iOS applications on real devices and simulators',
  },
  performance: {
    description: 'Performance Logs - Debug Timelines on real devices and simulators',
  },
  safariConsole: {
    description: 'Safari Console Logs - data written to the JS console in Safari',
  },
  safariNetwork: {
    description: 'Safari Network Logs - information about network operations undertaken by Safari',
  },
  server: {
    description: 'Appium server logs',
  },
};

function pick(mod, name) {
  return mod?.[name] ?? mod?.default?.[name];
}

async function extractLogs(d, logType, logsContainer, isEmpty) {
  if (isEmpty(logsContainer)) {
    throw new Error('No logs currently available. Is the device/simulator started?');
  }

  const logObject = logsContainer[logType];
  if (logObject) {
    return await logObject.getLogs();
  }
  if (logType in LOG_NAMES_TO_CAPABILITY_NAMES_MAP) {
    throw new Error(
      `${logType} logs are not enabled. Make sure you've set a proper value ` +
        `to the 'appium:${LOG_NAMES_TO_CAPABILITY_NAMES_MAP[logType]}' capability.`,
    );
  }
  throw new Error(
    `No logs of type '${logType}' found. Supported log types are: ${Object.keys(SUPPORTED_LOG_TYPES).join(', ')}.`,
  );
}

function nativeLogEntryToSeleniumEntry(x, toLogEntry, isEmpty) {
  const msg = isEmpty(x.prefix) ? x.message : `[${x.prefix}] ${x.message}`;
  return toLogEntry(msg.replace(COLOR_CODE_PATTERN, ''), x.timestamp ?? Date.now());
}

export const monitor = {
  async startNetworkMonitor(d, a, load) {
    const {requireRealDevice} = await load('commands/helpers/guards.js');
    const appiumDriver = await load('npm:appium/driver.js');
    const errors = pick(appiumDriver, 'errors');
    const {supportsApiLevel18} = await load('utils/index.js');
    const {NetworkMonitorSession} = await load('device/network-monitor-session.js');

    requireRealDevice(d, 'DVT network monitor');

    if (!supportsApiLevel18(d.opts.platformVersion, d.opts.platformName)) {
      throw new errors.InvalidArgumentError(
        `mobile: startNetworkMonitor requires iOS/tvOS 18 or newer. ` +
          `The current platformVersion is '${d.opts.platformVersion ?? 'unknown'}'.`,
      );
    }

    const existing = d._networkMonitorSession;
    if (existing?.isRunning()) {
      d.log.info(`DVT network monitor is already active; continuing`);
      // Waits for an in-flight start and shares its outcome; no-op once streaming
      await existing.start(d.eventEmitter);
      return;
    }
    if (d._networkMonitorSession) {
      d._networkMonitorSession = null;
    }

    const session = new NetworkMonitorSession(d.log, d.device.udid, d.remoteXPCFacade);
    // Store before starting so concurrent starts and teardown can see and interrupt it
    d._networkMonitorSession = session;
    try {
      await session.start(d.eventEmitter);
    } catch (e) {
      await session.interrupt();
      if (d._networkMonitorSession === session) {
        d._networkMonitorSession = null;
      }
      throw e;
    }
  },

  async stopNetworkMonitor(d, a, load) {
    const session = d._networkMonitorSession;
    if (!session) {
      d.log.info('Network monitor has not been started; nothing to stop');
      return;
    }
    await session.interrupt();
    // A newer session may have been registered while this one was closing
    if (d._networkMonitorSession === session) {
      d._networkMonitorSession = null;
    }
  },

  async startSystemMonitor(d, a, load) {
    const {requireRealDevice} = await load('commands/helpers/guards.js');
    const appiumDriver = await load('npm:appium/driver.js');
    const errors = pick(appiumDriver, 'errors');
    const {supportsApiLevel18} = await load('utils/index.js');
    const {SystemMonitorSession} = await load('device/system-monitor-session.js');

    requireRealDevice(d, 'DVT system monitor');

    if (!supportsApiLevel18(d.opts.platformVersion, d.opts.platformName)) {
      throw new errors.InvalidArgumentError(
        `mobile: startSystemMonitor requires iOS/tvOS 18 or newer. ` +
          `The current platformVersion is '${d.opts.platformVersion ?? 'unknown'}'.`,
      );
    }

    const intervalMs = a?.intervalMs;
    const existing = d._systemMonitorSession;
    if (existing?.isRunning()) {
      d.log.info(`DVT system monitor is already active; continuing`);
      // Waits for an in-flight start and shares its outcome; no-op once streaming
      await existing.start(d.eventEmitter, {intervalMs});
      return;
    }
    if (d._systemMonitorSession) {
      d._systemMonitorSession = null;
    }

    const session = new SystemMonitorSession(d.log, d.device.udid, d.remoteXPCFacade);
    // Store before starting so concurrent starts and teardown can see and interrupt it
    d._systemMonitorSession = session;
    try {
      await session.start(d.eventEmitter, {intervalMs});
    } catch (e) {
      await session.interrupt();
      if (d._systemMonitorSession === session) {
        d._systemMonitorSession = null;
      }
      throw e;
    }
  },

  async stopSystemMonitor(d, a, load) {
    const session = d._systemMonitorSession;
    if (!session) {
      d.log.info('System monitor has not been started; nothing to stop');
      return;
    }
    await session.interrupt();
    // A newer session may have been registered while this one was closing
    if (d._systemMonitorSession === session) {
      d._systemMonitorSession = null;
    }
  },

  async listConditionInducers(d, a, load) {
    const {requireRealDevice} = await load('commands/helpers/guards.js');
    const {createConditionInducer} = await load('device/condition-inducer-client.js');
    requireRealDevice(d, 'Condition inducer');

    const facade =
      d._conditionInducer ??
      (await createConditionInducer({
        udid: d.device.udid,
        log: d.log,
        remoteXPCFacade: d.remoteXPCFacade,
      }));
    return await facade.list();
  },

  async enableConditionInducer(d, a, load) {
    const {requireRealDevice} = await load('commands/helpers/guards.js');
    const {createConditionInducer} = await load('device/condition-inducer-client.js');
    requireRealDevice(d, 'Condition inducer');

    const {conditionID, profileID} = a;
    if (d._conditionInducer?.isActive()) {
      throw d.log.errorWithException(
        `Condition inducer is already running. Disable it first in order to call 'enable' again.`,
      );
    }

    const facade = await createConditionInducer({
      udid: d.device.udid,
      log: d.log,
      remoteXPCFacade: d.remoteXPCFacade,
    });
    d._conditionInducer = facade;

    try {
      return await facade.enable(conditionID, profileID);
    } catch (err) {
      d._conditionInducer = null;
      try {
        await facade.close();
      } catch {}
      throw d.log.errorWithException(`Condition inducer '${profileID}' cannot be enabled: '${err.message}'`);
    }
  },

  async disableConditionInducer(d, a, load) {
    const {requireRealDevice} = await load('commands/helpers/guards.js');
    requireRealDevice(d, 'Condition inducer');

    if (!d._conditionInducer) {
      d.log.warn('Condition inducer is not active');
      return false;
    }

    try {
      return await d._conditionInducer.disable();
    } finally {
      try {
        await d._conditionInducer.close();
      } catch {}
      d._conditionInducer = null;
    }
  },

  async startLogsBroadcast(d, a, load) {
    const appiumDriver = await load('npm:appium/driver.js');
    const DEFAULT_WS_PATHNAME_PREFIX = pick(appiumDriver, 'DEFAULT_WS_PATHNAME_PREFIX');
    const {isEmpty} = await load('utils/index.js');
    const wsModule = await load('npm:ws');
    const WebSocket = pick(wsModule, 'WebSocket') ?? wsModule.default;
    const WebSocketServer = pick(wsModule, 'WebSocketServer') ?? WebSocket?.WebSocketServer;

    const pathname = `${DEFAULT_WS_PATHNAME_PREFIX}/session/${d.sessionId}/appium/device/syslog`;
    if (!isEmpty(await d.server.getWebSocketHandlers(pathname))) {
      d.log.debug(`The system logs broadcasting web socket server is already listening at ${pathname}`);
      return;
    }

    d.log.info(`Assigning system logs broadcasting web socket server to ${pathname}`);
    // https://github.com/websockets/ws/blob/master/doc/ws.md
    const wss = new WebSocketServer({noServer: true});
    // Tracks every currently connected listener socket so log lines get
    // broadcast to all of them, not just the one that connected first.
    const connectedSockets = new Set();
    wss.on('connection', (socket, req) => {
      if (req) {
        const remoteIp = isEmpty(req.headers['x-forwarded-for'])
          ? req.connection?.remoteAddress
          : req.headers['x-forwarded-for'];
        d.log.debug(`Established a new system logs listener web socket connection from ${String(remoteIp)}`);
      } else {
        d.log.debug('Established a new system logs listener web socket connection');
      }

      connectedSockets.add(socket);
      if (!d._syslogWebsocketListener) {
        d._syslogWebsocketListener = (logRecord) => {
          for (const connectedSocket of connectedSockets) {
            if (connectedSocket.readyState === WebSocket.OPEN) {
              connectedSocket.send(logRecord.message);
            }
          }
        };
        d.logs?.syslog?.on('output', d._syslogWebsocketListener);
      }

      socket.on('close', (code, reason) => {
        connectedSockets.delete(socket);
        if (connectedSockets.size === 0 && d._syslogWebsocketListener) {
          d.logs?.syslog?.removeListener('output', d._syslogWebsocketListener);
          d._syslogWebsocketListener = null;
        }

        let closeMsg = 'System logs listener web socket is closed.';
        if (code) {
          closeMsg += ` Code: ${code}.`;
        }
        if (!isEmpty(reason)) {
          closeMsg += ` Reason: ${reason.toString()}.`;
        }
        d.log.debug(closeMsg);
      });
    });
    await d.server.addWebSocketHandler(pathname, wss);
  },

  async stopLogsBroadcast(d, a, load) {
    const appiumDriver = await load('npm:appium/driver.js');
    const DEFAULT_WS_PATHNAME_PREFIX = pick(appiumDriver, 'DEFAULT_WS_PATHNAME_PREFIX');
    const {isEmpty} = await load('utils/index.js');
    const pathname = `${DEFAULT_WS_PATHNAME_PREFIX}/session/${d.sessionId}/appium/device/syslog`;
    if (isEmpty(await d.server.getWebSocketHandlers(pathname))) {
      return;
    }

    d.log.debug('Stopping the system logs broadcasting web socket server');
    await d.server.removeWebSocketHandler(pathname);
  },

  async getLog(d, a, load) {
    const appiumDriver = await load('npm:appium/driver.js');
    const errors = pick(appiumDriver, 'errors');
    const {isEmpty} = await load('utils/index.js');

    const logType = a.type;
    d.log.debug(`Retrieving '${logType}' logs`);

    if (!Object.prototype.hasOwnProperty.call(SUPPORTED_LOG_TYPES, logType)) {
      throw new errors.InvalidArgumentError(
        `Unsupported log type '${logType}'. Supported log types: ${Object.keys(SUPPORTED_LOG_TYPES).join(', ')}`,
      );
    }

    if (logType === 'server') {
      d.assertFeatureEnabled(GET_SERVER_LOGS_FEATURE);
      const {toLogEntry} = await load('device/log/helpers.js');
      return d.log.unwrap().record.map((x) => nativeLogEntryToSeleniumEntry(x, toLogEntry, isEmpty));
    }

    return await extractLogs(d, logType, d.logs, isEmpty);
  },

  async getLogTypes(d, a, load) {
    d.log.debug('Retrieving supported log types');
    return Object.keys(SUPPORTED_LOG_TYPES);
  },
};
