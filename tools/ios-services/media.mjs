// Adapted from appium-xcuitest-driver 13.17.10 (Apache-2.0). See NOTICE.
import {bindings} from './bindings.mjs';

// media-stream
async function media_stream(load) {
  const {errors} = await load('npm:appium/driver.js');
  const {
    DEFAULT_BATCH_MS,
    DEFAULT_IDLE_HEARTBEAT_MS,
    MAX_BATCH_MS,
    MAX_BITRATE,
    MAX_DISPLAY_ID,
    MAX_FPS,
    MAX_IDLE_HEARTBEAT_MS,
    MAX_KEYFRAME_INTERVAL_MS,
    MEDIA_STREAM_MODULE,
    MEDIA_UNITS_EVENT,
    MIN_IDLE_HEARTBEAT_MS,
    MIN_KEYFRAME_INTERVAL_MS,
    MIN_SIMULATOR_XCODE_MAJOR,
  } = await load('device/media-stream/constants.js');
  const {DeviceMediaSource, isDeviceStreamingSupported} = await load('device/media-stream/device-source.js');
  const {describeMissingH264Encoder, loadMediaProxy} = await load('device/media-stream/media-proxy.js');
  const {SimulatorMediaSource} = await load('device/media-stream/simulator-source.js');
  const {MediaStream} = await load('device/media-stream/stream.js');
  const {supportsApiLevel27} = await load('utils/index.js');
  const {BIDI_EVENT_NAME} = await load('commands/bidi/constants.js');

  async function mobileStartMediaStream(
    kind,
    codec,
    fps,
    bitrate,
    quality,
    scale,
    audio,
    displayId,
    batchMs = DEFAULT_BATCH_MS,
    idleHeartbeatMs = DEFAULT_IDLE_HEARTBEAT_MS,
    keyFrameIntervalMs,
  ) {
    const opts = {
      kind,
      codec,
      fps,
      bitrate,
      quality,
      scale,
      audio,
      displayId,
      batchMs,
      idleHeartbeatMs,
      keyFrameIntervalMs,
    };
    validateOpts(opts);
    if (
      !this.isSimulator() &&
      displayId !== undefined &&
      !(/^\d{1,10}$/.test(displayId) && Number(displayId) <= MAX_DISPLAY_ID)
    ) {
      throw new errors.InvalidArgumentError(`'displayId' must be a numeric display id, got '${displayId}'`);
    }
    const caps = await getCapabilities(this);
    if (!caps.supported) {
      throw new errors.InvalidArgumentError(`Media streaming is not available: ${caps.reason?.message}`);
    }
    if (!caps.kinds.includes(kind)) {
      throw new errors.InvalidArgumentError(
        `Kind '${kind}' is not available for ${caps.source} streaming${caps.reason ? `: ${caps.reason.message}` : ''}`,
      );
    }
    if (kind === 'video' && !caps.codecs.includes(codec ?? 'h264')) {
      throw new errors.InvalidArgumentError(
        `Codec '${codec ?? 'h264'}' is not available for ${caps.source} streaming, use one of: ${caps.codecs.join(', ')}`,
      );
    }
    if (audio && !caps.audio) {
      throw new errors.InvalidArgumentError(`Audio is not available for ${caps.source} streaming yet`);
    }
    const source = this.isSimulator()
      ? new SimulatorMediaSource(this.device, opts)
      : new DeviceMediaSource(this.remoteXPCFacade, opts, this.log);
    const streams = (this._mediaStreams ??= new Map());
    if (!this.isSimulator() && streams.size > 0) {
      throw new errors.InvalidArgumentError(
        'A real device runs one media stream at a time, stop the running one first and retry',
      );
    }
    if ([...streams.values()].some((s) => s.kind === kind && !s.isStopped)) {
      throw new errors.InvalidArgumentError(`A ${kind} media stream is already running in this session`);
    }
    let handedOut = false;
    const stream = new MediaStream(source, opts, {
      emit: (event) => {
        if (hasSubscribers(this, event.method)) {
          this.eventEmitter.emit(BIDI_EVENT_NAME, event);
        }
      },
      emitter: this.eventEmitter,
      hasSubscribers: () => hasSubscribers(this, MEDIA_UNITS_EVENT),
      log: this.log,
      onEnded: (id) => {
        if (this._mediaStreams?.delete(id) && handedOut) {
          (this._endedMediaStreams ??= new Set()).add(id);
        }
      },
    });
    streams.set(stream.streamId, stream);
    try {
      const info = await stream.start();
      handedOut = true;
      return info;
    } catch (e) {
      await stream.stop('failed to start');
      throw e instanceof TypeError || e instanceof RangeError
        ? new errors.InvalidArgumentError(e.message)
        : e;
    }
  }
  async function mobileStopMediaStream(streamId) {
    const stream = this._mediaStreams?.get(streamId);
    if (!stream) {
      if (this._endedMediaStreams?.has(streamId)) {
        return;
      }
      throw new errors.InvalidArgumentError(`Unknown media stream id '${streamId}'`);
    }
    await stream.stop();
  }
  async function mobileGetMediaStreamCapabilities() {
    return await getCapabilities(this);
  }
  async function getCapabilities(driver) {
    if (!driver.isSimulator()) {
      return await getDeviceCapabilities(driver);
    }
    const base = {
      source: 'simulator',
      kinds: ['video', 'jpeg'],
      codecs: ['h264', 'hevc'],
      audio: true,
    };
    const major = driver.xcodeVersion?.major;
    if (major !== undefined && major < MIN_SIMULATOR_XCODE_MAJOR) {
      return unsupported(base.source, {
        code: 'xcode_too_old',
        message: `Simulator media streaming requires Xcode ${MIN_SIMULATOR_XCODE_MAJOR}+, found ${major}`,
      });
    }
    return {...base, supported: true};
  }
  async function getDeviceCapabilities(driver) {
    const source = 'device';
    if (!supportsApiLevel27(driver.opts.platformVersion)) {
      return unsupported(source, {
        code: 'os_too_old',
        message: `Real device media streaming requires iOS/tvOS 27+, found ${driver.opts.platformVersion}`,
      });
    }
    if (!(await driver.remoteXPCFacade.isTunnelTier())) {
      return unsupported(source, {
        code: 'tunnel_required',
        message: 'Real device media streaming requires a RemoteXPC tunnel',
      });
    }
    try {
      if (!(await isDeviceStreamingSupported(driver.remoteXPCFacade))) {
        return unsupported(source, {
          code: 'device_streaming_unsupported',
          message: 'The device does not support media streaming (requires iOS/tvOS 27+)',
        });
      }
    } catch (e) {
      return unsupported(source, {
        code: 'device_unreachable',
        message: `Cannot ask the device whether it supports media streaming: ${e.message}`,
      });
    }
    let noH264;
    try {
      noH264 = describeMissingH264Encoder(await loadMediaProxy());
    } catch (e) {
      return unsupported(source, {code: 'media_proxy_unavailable', message: e.message});
    }
    if (noH264) {
      return {
        supported: true,
        source,
        kinds: ['jpeg'],
        codecs: [],
        audio: false,
        reason: {code: 'h264_encoder_unavailable', message: noH264},
      };
    }
    return {supported: true, source, kinds: ['video', 'jpeg'], codecs: ['h264'], audio: true};
  }
  function unsupported(source, reason) {
    return {supported: false, reason, source, kinds: [], codecs: [], audio: false};
  }
  function hasSubscribers(driver, method) {
    return [method, MEDIA_STREAM_MODULE].some((e) => (driver.bidiEventSubs[e]?.length ?? 0) > 0);
  }
  function validateOpts({
    kind,
    codec,
    fps,
    bitrate,
    quality,
    scale,
    audio,
    batchMs,
    idleHeartbeatMs,
    keyFrameIntervalMs,
  }) {
    if (kind !== 'video' && kind !== 'jpeg') {
      throw new errors.InvalidArgumentError(`'kind' must be either 'video' or 'jpeg', got '${String(kind)}'`);
    }
    const wrongKind = kind === 'video' ? {quality, scale} : {codec, bitrate, audio, keyFrameIntervalMs};
    const offending = Object.entries(wrongKind).filter(([, v]) => v !== undefined);
    if (offending.length) {
      throw new errors.InvalidArgumentError(
        `${offending.map(([k]) => `'${k}'`).join(', ')} not supported for kind '${kind}'`,
      );
    }
    if (codec !== undefined && codec !== 'h264' && codec !== 'hevc') {
      throw new errors.InvalidArgumentError(
        `'codec' must be either 'h264' or 'hevc', got '${String(codec)}'`,
      );
    }
    if (audio !== undefined && typeof audio !== 'boolean') {
      throw new errors.InvalidArgumentError(`'audio' must be a boolean, got '${String(audio)}'`);
    }
    const ranges = [
      ['fps', fps, 1, MAX_FPS],
      ['bitrate', bitrate, 1, MAX_BITRATE],
      ['quality', quality, 0, 100],
      ['scale', scale, 1, 100],
    ];
    for (const [name, value, min, max] of ranges) {
      if (value !== undefined && !(Number.isFinite(value) && value >= min && value <= max)) {
        throw new errors.InvalidArgumentError(
          `'${name}' must be a number ${max === Infinity ? `>= ${min}` : `between ${min} and ${max}`}, got '${String(value)}'`,
        );
      }
    }
    if (!Number.isInteger(batchMs) || batchMs < 0 || batchMs > MAX_BATCH_MS) {
      throw new errors.InvalidArgumentError(
        `'batchMs' must be an integer between 0 and ${MAX_BATCH_MS}, got '${String(batchMs)}'`,
      );
    }
    if (
      !Number.isInteger(idleHeartbeatMs) ||
      (idleHeartbeatMs !== 0 &&
        (idleHeartbeatMs < MIN_IDLE_HEARTBEAT_MS || idleHeartbeatMs > MAX_IDLE_HEARTBEAT_MS))
    ) {
      throw new errors.InvalidArgumentError(
        `'idleHeartbeatMs' must be 0 or an integer between ${MIN_IDLE_HEARTBEAT_MS} and ${MAX_IDLE_HEARTBEAT_MS}, got '${String(idleHeartbeatMs)}'`,
      );
    }
    if (
      keyFrameIntervalMs !== undefined &&
      keyFrameIntervalMs !== 0 &&
      !(
        Number.isInteger(keyFrameIntervalMs) &&
        keyFrameIntervalMs >= MIN_KEYFRAME_INTERVAL_MS &&
        keyFrameIntervalMs <= MAX_KEYFRAME_INTERVAL_MS
      )
    ) {
      throw new errors.InvalidArgumentError(
        `'keyFrameIntervalMs' must be 0 or an integer between ${MIN_KEYFRAME_INTERVAL_MS} and ${MAX_KEYFRAME_INTERVAL_MS}, got '${String(keyFrameIntervalMs)}'`,
      );
    }
  }
  return {
    startMediaStream: (d, a) =>
      mobileStartMediaStream.call(
        d,
        a.kind,
        a.codec,
        a.fps,
        a.bitrate,
        a.quality,
        a.scale,
        a.audio,
        a.displayId,
        a.batchMs,
        a.idleHeartbeatMs,
        a.keyFrameIntervalMs,
      ),
    stopMediaStream: (d, a) => mobileStopMediaStream.call(d, a.streamId),
    getMediaStreamCapabilities: (d, a) => mobileGetMediaStreamCapabilities.call(d),
  };
}

// xctest-record-screen
async function xctest_record_screen(load) {
  const {default: os} = await import('node:os');
  const {default: path} = await import('node:path');
  const {fs, util} = await load('npm:appium/support.js');
  const {formatTunnelAvailabilityMessage, isTunnelAvailabilityError} = await load(
    'device/remote-xpc/index.js',
  );
  const {XctestAttachmentDeletionClient} = await load('device/xctest-attachment-deletion-client.js');
  const {encodeBase64OrUpload} = await load('commands/helpers/network.js');

  const MOV_EXT = '.mov';
  const SIMULATOR_XCTEST_RECORDING_ATTACHMENT_GLOB = '*/{,tmp/}Attachments/*';
  const XCTEST_SCREEN_RECORD_FEATURE = 'xctest_screen_record';
  const DOMAIN_IDENTIFIER = 'com.apple.testmanagerd';
  const DOMAIN_TYPE = 'appDataContainer';
  const USERNAME = 'mobile';
  const REAL_DEVICE_XCTEST_ATTACHMENT_SUBDIRECTORIES = ['Attachments', 'tmp/Attachments'];
  class XcTestScreenRecordingRetriever {
    log;
    constructor(log) {
      this.log = log;
    }
    static nameMatchesUuid(name, uuid) {
      return name.toUpperCase() === uuid.toUpperCase();
    }
  }
  class SimulatorXcTestScreenRecordingRetriever extends XcTestScreenRecordingRetriever {
    device;
    constructor(device, log) {
      super(log);
      this.device = device;
    }
    async retrieve(uuid) {
      const dataRoot = this.device.getDir();
      const internalDaemonRoot = path.resolve(dataRoot, 'Containers', 'Data', 'InternalDaemon');
      const attachmentPaths = await fs.glob(SIMULATOR_XCTEST_RECORDING_ATTACHMENT_GLOB, {
        cwd: internalDaemonRoot,
        absolute: true,
      });
      const videoPath = attachmentPaths.find((fp) =>
        XcTestScreenRecordingRetriever.nameMatchesUuid(path.basename(fp), uuid),
      );
      if (!videoPath) {
        throw new Error(
          `Unable to locate XCTest screen recording identified by '${uuid}' for the Simulator ${this.device.udid}`,
        );
      }
      const {size} = await fs.stat(videoPath);
      this.log.debug(`Located the video at '${videoPath}' (${util.toReadableSizeString(size)})`);
      return videoPath;
    }
  }
  class RealDeviceXcTestScreenRecordingRetriever extends XcTestScreenRecordingRetriever {
    device;
    tmpDir;
    constructor(device, tmpDir, log) {
      super(log);
      this.device = device;
      this.tmpDir = tmpDir;
    }
    async retrieve(uuid) {
      const attachment = await this.findAttachment(uuid);
      if (!attachment) {
        throw new Error(
          `Unable to locate XCTest screen recording identified by '${uuid}' for the device ${this.device.udid}`,
        );
      }
      const videoPath = path.join(this.tmpDir, `${uuid}${MOV_EXT}`);
      const {subdirectory, fileName} = attachment;
      await this.device.devicectl.pullFile(`${subdirectory}/${fileName}`, videoPath, {
        username: USERNAME,
        domainIdentifier: DOMAIN_IDENTIFIER,
        domainType: DOMAIN_TYPE,
      });
      const {size} = await fs.stat(videoPath);
      this.log.debug(`Pulled the video to '${videoPath}' (${util.toReadableSizeString(size)})`);
      return videoPath;
    }
    async findAttachment(uuid) {
      for (const subdirectory of REAL_DEVICE_XCTEST_ATTACHMENT_SUBDIRECTORIES) {
        let fileNames;
        try {
          fileNames = await this.device.devicectl.listFiles(DOMAIN_TYPE, DOMAIN_IDENTIFIER, {
            username: USERNAME,
            subdirectory,
          });
        } catch {
          continue;
        }
        const fileName = fileNames.find((name) => XcTestScreenRecordingRetriever.nameMatchesUuid(name, uuid));
        if (fileName) {
          return {subdirectory, fileName};
        }
      }
      return null;
    }
  }
  async function mobileStartXctestScreenRecording(fps, codec) {
    if (this.isRealDevice()) {
      const canDeleteAfterStop = await this.remoteXPCFacade.isTunnelTier().catch(() => false);
      if (!canDeleteAfterStop) {
        this.assertFeatureEnabled(XCTEST_SCREEN_RECORD_FEATURE);
      }
    }
    const opts = {};
    if (Number.isInteger(codec)) {
      opts.codec = codec;
    }
    if (Number.isInteger(fps)) {
      opts.fps = fps;
    }
    const response = await this.proxyCommand('/wda/video/start', 'POST', opts);
    this.log.info(`Started a new screen recording: ${JSON.stringify(response)}`);
    return response;
  }
  async function mobileGetXctestScreenRecordingInfo() {
    return await this.proxyCommand('/wda/video', 'GET');
  }
  async function mobileStopXctestScreenRecording(
    remotePath,
    user,
    pass,
    headers,
    fileFieldName,
    formFields,
    method = 'PUT',
  ) {
    const screenRecordingInfo = await mobileGetXctestScreenRecordingInfo.call(this);
    if (!screenRecordingInfo) {
      throw new Error('There is no active screen recording. Did you start one beforehand?');
    }
    this.log.debug(`Stopping the active screen recording: ${JSON.stringify(screenRecordingInfo)}`);
    await this.proxyCommand('/wda/video/stop', 'POST', {});
    const videoPath = await createXcTestScreenRecordingRetriever(this).retrieve(screenRecordingInfo.uuid);
    const result = {
      ...screenRecordingInfo,
      payload: '', // Will be set below
    };
    let encodeOrUploadError;
    let attachmentDeleteError;
    try {
      result.payload = await encodeBase64OrUpload(videoPath, remotePath, {
        user,
        pass,
        headers,
        fileFieldName,
        formFields,
        method,
      });
    } catch (err) {
      encodeOrUploadError = err;
    } finally {
      await fs.rimraf(videoPath);
      if (this.isRealDevice() && (await this.remoteXPCFacade.isTunnelTier().catch(() => false))) {
        try {
          const deletionClient = new XctestAttachmentDeletionClient(this.remoteXPCFacade);
          await deletionClient.deleteAttachmentsByUuid([screenRecordingInfo.uuid]);
        } catch (deleteErr) {
          if (encodeOrUploadError === undefined) {
            if (this.isFeatureEnabled(XCTEST_SCREEN_RECORD_FEATURE) && isTunnelAvailabilityError(deleteErr)) {
              this.log.warn(
                `Could not delete XCTest attachment on device: ${formatTunnelAvailabilityMessage(deleteErr)}`,
              );
            } else {
              attachmentDeleteError = deleteErr;
            }
          } else {
            this.log.warn(
              `Could not delete XCTest attachment on device (encode/upload had already failed): ${deleteErr?.message ?? deleteErr}`,
            );
          }
        }
      }
    }
    if (encodeOrUploadError !== undefined) {
      throw encodeOrUploadError;
    }
    if (attachmentDeleteError !== undefined) {
      throw attachmentDeleteError;
    }
    return result;
  }
  function createXcTestScreenRecordingRetriever(driver) {
    if (driver.isRealDevice()) {
      return new RealDeviceXcTestScreenRecordingRetriever(
        driver.device,
        driver.opts.tmpDir || os.tmpdir(),
        driver.log,
      );
    }
    return new SimulatorXcTestScreenRecordingRetriever(driver.device, driver.log);
  }
  return {
    startXCTestScreenRecording: (d, a) => mobileStartXctestScreenRecording.call(d, a.fps, a.codec),
    getXCTestScreenRecordingInfo: (d, a) => mobileGetXctestScreenRecordingInfo.call(d),
    stopXCTestScreenRecording: (d, a) =>
      mobileStopXctestScreenRecording.call(
        d,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      ),
  };
}

export const media = {
  ...bindings(media_stream, ['startMediaStream', 'stopMediaStream', 'getMediaStreamCapabilities']),
  ...bindings(xctest_record_screen, [
    'startXCTestScreenRecording',
    'getXCTestScreenRecordingInfo',
    'stopXCTestScreenRecording',
  ]),
};
