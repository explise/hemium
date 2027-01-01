// Adapted from appium-xcuitest-driver 13.17.10 (Apache-2.0). See NOTICE.
import {bindings} from './bindings.mjs';

// recordscreen
async function recordscreen(load) {
  const WDA_BASE_URL = 'http://127.0.0.1';
  const {errors} = await load('npm:appium/driver.js');
  const {fs, tempDir, util} = await load('npm:appium/support.js');
  const {FfmpegFiltergraphValidator} = await load('utils/index.js');
  const {encodeBase64OrUpload} = await load('commands/helpers/network.js');
  const {ScreenRecorder} = await load('commands/recordscreen.js');
  const MAX_RECORDING_TIME_SEC = 4200;
  const DEFAULT_RECORDING_TIME_SEC = 60 * 3;
  const DEFAULT_FPS = 10;
  const DEFAULT_QUALITY = 'medium';
  const DEFAULT_MJPEG_SERVER_PORT = 9100;
  const DEFAULT_VCODEC = 'mjpeg';
  const MP4_EXT = '.mp4';
  const SAFE_VIDEO_FILTERS = new Set([
    'boxblur',
    'colorchannelmixer',
    'crop',
    'drawbox',
    'eq',
    'fade',
    'format',
    'fps',
    'gblur',
    'hflip',
    'hue',
    'lut',
    'lutrgb',
    'lutyuv',
    'negate',
    'null',
    'pad',
    'rotate',
    'scale',
    'select',
    'setdar',
    'setpts',
    'setsar',
    'tpad',
    'transpose',
    'trim',
    'unsharp',
    'vflip',
  ]);
  const SAFE_HARDWARE_VIDEO_FILTERS = new Set([
    'hwdownload',
    'hwmap',
    'hwupload',
    'pad_vaapi',
    'scale_cuda',
    'scale_qsv',
    'scale_vaapi',
    'scale_vt',
    'transpose_vaapi',
    'transpose_vt',
    'vpp_qsv',
  ]);
  const QUALITY_MAPPING = {
    low: 10,
    medium: 25,
    high: 75,
    photo: 100,
  };
  async function startRecordingScreen(options = {}) {
    const {
      videoType = DEFAULT_VCODEC,
      timeLimit = DEFAULT_RECORDING_TIME_SEC,
      videoQuality = DEFAULT_QUALITY,
      videoFps = DEFAULT_FPS,
      videoFilters,
      videoScale,
      forceRestart,
      pixelFormat,
      hardwareAcceleration,
    } = options;
    assertSafeUserFilters(options);
    let result = '';
    if (!forceRestart) {
      this.log.info(
        `Checking if there is/was a previous screen recording. ` +
          `Set 'forceRestart' option to 'true' if you'd like to skip this step.`,
      );
      result = (await stopRecordingScreen.call(this, options)) ?? result;
    }
    const videoPath = await tempDir.path({
      prefix: `appium_${Math.random().toString(16).substring(2, 8)}`,
      suffix: MP4_EXT,
    });
    const screenRecorder = new ScreenRecorder(this.device.udid, this.log, videoPath, {
      remotePort: this.opts.mjpegServerPort || DEFAULT_MJPEG_SERVER_PORT,
      remoteUrl: this.opts.wdaBaseUrl || WDA_BASE_URL,
      videoType,
      videoFilters,
      videoScale,
      videoFps: typeof videoFps === 'string' ? parseInt(videoFps, 10) : videoFps,
      pixelFormat,
      hardwareAcceleration,
    });
    if (this._recentScreenRecorder) {
      if (!(await this._recentScreenRecorder.interrupt(true))) {
        throw this.log.errorWithException('Unable to stop screen recording process');
      }
      await this._recentScreenRecorder.cleanup();
      this._recentScreenRecorder = null;
    }
    const timeoutSeconds = parseFloat(String(timeLimit));
    if (isNaN(timeoutSeconds) || timeoutSeconds > MAX_RECORDING_TIME_SEC || timeoutSeconds <= 0) {
      throw this.log.errorWithException(
        `The timeLimit value must be in range [1, ${MAX_RECORDING_TIME_SEC}] seconds. ` +
          `The value of '${timeLimit}' has been passed instead.`,
      );
    }
    let {mjpegServerScreenshotQuality, mjpegServerFramerate} = await this.proxyCommand(
      '/appium/settings',
      'GET',
    );
    if (videoQuality) {
      const quality = Number.isInteger(videoQuality)
        ? videoQuality
        : QUALITY_MAPPING[String(videoQuality).toLowerCase()];
      if (!quality) {
        throw new Error(
          `videoQuality value should be one of ${JSON.stringify(Object.keys(QUALITY_MAPPING))} or a number in range 1..100. ` +
            `'${videoQuality}' is given instead`,
        );
      }
      mjpegServerScreenshotQuality = mjpegServerScreenshotQuality !== quality ? quality : undefined;
    } else {
      mjpegServerScreenshotQuality = undefined;
    }
    if (videoFps) {
      const fps = parseInt(String(videoFps), 10);
      if (isNaN(fps)) {
        throw new Error(
          `videoFps value should be a valid number in range 1..60. ` + `'${videoFps}' is given instead`,
        );
      }
      mjpegServerFramerate = mjpegServerFramerate !== fps ? fps : undefined;
    } else {
      mjpegServerFramerate = undefined;
    }
    if (util.hasValue(mjpegServerScreenshotQuality) || util.hasValue(mjpegServerFramerate)) {
      await this.proxyCommand('/appium/settings', 'POST', {
        settings: {
          mjpegServerScreenshotQuality,
          mjpegServerFramerate,
        },
      });
    }
    try {
      await screenRecorder.start(timeoutSeconds * 1000);
    } catch (e) {
      await screenRecorder.interrupt(true);
      await screenRecorder.cleanup();
      throw e;
    }
    this._recentScreenRecorder = screenRecorder;
    return result;
  }
  async function stopRecordingScreen(options = {}) {
    if (!this._recentScreenRecorder) {
      this.log.info('Screen recording is not running. There is nothing to stop.');
      return '';
    }
    try {
      const videoPath = await this._recentScreenRecorder.finish();
      if (!(await fs.exists(videoPath))) {
        throw this.log.errorWithException(
          `The screen recorder utility has failed ` +
            `to store the actual screen recording at '${videoPath}'`,
        );
      }
      return await encodeBase64OrUpload(videoPath, options.remotePath, options);
    } finally {
      const screenRecorder = this._recentScreenRecorder;
      await screenRecorder.interrupt(true);
      if (!screenRecorder.isRecording()) {
        await screenRecorder.cleanup();
        this._recentScreenRecorder = null;
      }
    }
  }
  function assertSafeUserFilters({videoFilters, videoScale, hardwareAcceleration}) {
    for (const [optionName, optionValue] of [
      ['videoFilters', videoFilters],
      ['videoScale', videoScale],
    ]) {
      if (optionValue !== undefined && optionValue !== null && typeof optionValue !== 'string') {
        throw new errors.InvalidArgumentError(
          `The ${optionName} value must be a string. ${JSON.stringify(optionValue)} has been passed instead`,
        );
      }
    }
    const [optionName, optionValue, filtergraph] = videoFilters
      ? ['videoFilters', videoFilters, videoFilters]
      : ['videoScale', videoScale, videoScale && `scale=${videoScale}`];
    if (!filtergraph) {
      return;
    }
    const allowedFilters = ['videoToolbox', 'cuda', 'amf_dx11', 'qsv', 'vaapi'].includes(hardwareAcceleration)
      ? new Set([...SAFE_VIDEO_FILTERS, ...SAFE_HARDWARE_VIDEO_FILTERS])
      : SAFE_VIDEO_FILTERS;
    const unsafePart = new FfmpegFiltergraphValidator(filtergraph).findUnsafePart(allowedFilters);
    if (unsafePart) {
      throw new errors.InvalidArgumentError(
        `The ${optionName} value '${optionValue}' is not allowed: ${unsafePart}. ` +
          `Only these ffmpeg filters are supported: ${[...allowedFilters].join(', ')}`,
      );
    }
  }
  return {
    startScreenRecording: (d, a) => startRecordingScreen.call(d, a),
    stopScreenRecording: (d, a) => stopRecordingScreen.call(d, a),
  };
}

// record-audio
async function record_audio(load) {
  const {fs, tempDir, util} = await load('npm:appium/support.js');
  const {encodeBase64OrUpload} = await load('commands/helpers/network.js');
  const {AudioRecorder} = await load('commands/record-audio.js');
  const MAX_RECORDING_TIME_SEC = 43200;
  const AUDIO_RECORD_FEAT_NAME = 'audio_record';
  const DEFAULT_SOURCE = 'avfoundation';
  const DEFAULT_EXT = '.mp4';
  const FFMPEG_BINARY = 'ffmpeg';
  async function startAudioRecording(
    audioInput,
    timeLimit = 180,
    audioCodec = 'aac',
    audioBitrate = '128k',
    audioChannels = 2,
    audioRate = 44100,
    forceRestart = false,
  ) {
    if (!this.isFeatureEnabled(AUDIO_RECORD_FEAT_NAME)) {
      throw this.log.errorWithException(
        `Audio capture feature must be enabled on the server side. ` +
          `Please set '--relaxed-security' or '--allow-insecure' with '${AUDIO_RECORD_FEAT_NAME}' option. ` +
          `Read https://github.com/appium/appium/blob/master/docs/en/writing-running-appium/security.md for more details.`,
      );
    }
    if (!audioInput) {
      throw this.log.errorWithException(
        `The mandatory audioInput option is not provided. Please set it ` +
          `to a correct value (e. g. ':1'). Use 'ffmpeg -f avfoundation -list_devices true -i ""' ` +
          `command to list available input sources`,
      );
    }
    if (this._audioRecorder?.isRecording()) {
      this.log.info(`There is an active audio recording process`);
      if (forceRestart) {
        this.log.info(`Stopping it because 'forceRestart' option is set to true`);
        if (!(await this._audioRecorder.interrupt(true))) {
          throw this.log.errorWithException('Unable to stop audio recording process');
        }
      } else {
        this.log.info(
          `Doing nothing. ` +
            `Set 'forceRestart' option to true if you'd like to start a new audio recording session`,
        );
        return;
      }
    }
    if (this._audioRecorder) {
      await this._audioRecorder.cleanup();
      this._audioRecorder = null;
    }
    const audioPath = await tempDir.path({
      prefix: `appium_${util.uuidV4().substring(0, 8)}`,
      suffix: DEFAULT_EXT,
    });
    const audioRecorder = new AudioRecorder(audioInput, this.log, audioPath, {
      audioSource: DEFAULT_SOURCE,
      audioCodec,
      audioBitrate,
      audioChannels: Number(audioChannels),
      audioRate: Number(audioRate),
    });
    const timeoutSeconds = parseInt(String(timeLimit), 10);
    if (isNaN(timeoutSeconds) || timeoutSeconds > MAX_RECORDING_TIME_SEC || timeoutSeconds <= 0) {
      throw this.log.errorWithException(
        `The timeLimit value must be in range [1, ${MAX_RECORDING_TIME_SEC}] seconds. ` +
          `The value of '${timeLimit}' has been passed instead.`,
      );
    }
    try {
      await audioRecorder.start(timeoutSeconds);
    } catch (e) {
      await audioRecorder.interrupt(true);
      await audioRecorder.cleanup();
      throw e;
    }
    this._audioRecorder = audioRecorder;
  }
  async function stopAudioRecording() {
    if (!this._audioRecorder) {
      this.log.info('Audio recording has not been started. There is nothing to stop');
      return '';
    }
    let resultPath;
    try {
      resultPath = await this._audioRecorder.finish();
      if (!(await fs.exists(resultPath))) {
        throw this.log.errorWithException(
          `${FFMPEG_BINARY} has failed ` + `to store the actual audio recording at '${resultPath}'`,
        );
      }
    } catch (e) {
      const audioRecorder = this._audioRecorder;
      await audioRecorder.interrupt(true);
      if (!audioRecorder.isRecording()) {
        await audioRecorder.cleanup();
        this._audioRecorder = null;
      }
      throw e;
    }
    return await encodeBase64OrUpload(resultPath);
  }
  return {
    startAudioRecording: (d, a) =>
      startAudioRecording.call(
        d,
        a.audioInput,
        a.timeLimit,
        a.audioCodec,
        a.audioBitrate,
        a.audioChannels,
        a.audioRate,
        a.forceRestart,
      ),
    stopAudioRecording: (d, a) => stopAudioRecording.call(d),
  };
}

// performance
async function performance(load) {
  const {fs, tempDir} = await load('npm:appium/support.js');
  const {isEmpty} = await load('utils/index.js');
  const {encodeBase64OrUpload} = await load('commands/helpers/network.js');
  const {PerfRecorder} = await load('commands/performance.js');
  const PERF_RECORD_FEAT_NAME = 'perf_record';
  const PERF_RECORD_SECURITY_MESSAGE =
    'Performance measurement requires relaxing security for simulator. ' +
    `Please set '--relaxed-security' or '--allow-insecure' with '${PERF_RECORD_FEAT_NAME}' ` +
    'referencing https://appium.github.io/appium-xcuitest-driver/latest/reference/security-flags/ for more details.';
  const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
  const DEFAULT_PROFILE_NAME = 'Activity Monitor';
  const DEFAULT_EXT = '.trace';
  const DEFAULT_PID = 'current';
  const XCTRACE = 'xctrace';
  const XCRUN = 'xcrun';
  async function mobileStartPerfRecord(
    timeout = DEFAULT_TIMEOUT_MS,
    profileName = DEFAULT_PROFILE_NAME,
    pid,
  ) {
    if (process.platform !== 'darwin') {
      throw this.log.errorWithException(
        `Performance recording requires macOS developer tools (${XCRUN} ${XCTRACE}) ` +
          `and cannot run from '${process.platform}'.`,
      );
    }
    if (!this.isFeatureEnabled(PERF_RECORD_FEAT_NAME) && !this.isRealDevice()) {
      throw this.log.errorWithException(PERF_RECORD_SECURITY_MESSAGE);
    }
    if (!isEmpty(this._perfRecorders)) {
      for (const recorder of this._perfRecorders.filter((x) => x.profileName === profileName)) {
        if (recorder.isRunning()) {
          this.log.debug(
            `Performance recorder for '${profileName}' on device '${this.device.udid}' ` +
              ` is already running. Doing nothing`,
          );
          return;
        }
        const recorderIndex = this._perfRecorders.indexOf(recorder);
        if (recorderIndex >= 0) {
          this._perfRecorders.splice(recorderIndex, 1);
        }
        await recorder.stop(true);
      }
    }
    let realPid;
    if (pid) {
      if (String(pid).toLowerCase() === DEFAULT_PID) {
        const appInfo = await this.proxyCommand('/wda/activeAppInfo', 'GET');
        realPid = appInfo.pid;
      } else {
        realPid = pid;
      }
    }
    const recorder = new PerfRecorder(await tempDir.openDir(), this.device.udid, {
      timeout: parseInt(String(timeout), 10),
      profileName,
      pid: realPid,
    });
    await recorder.start();
    this._perfRecorders = [...(this._perfRecorders || []), recorder];
  }
  async function mobileStopPerfRecord(
    remotePath,
    user,
    pass,
    method,
    profileName = DEFAULT_PROFILE_NAME,
    headers,
    fileFieldName,
    formFields,
    timeoutMs,
  ) {
    if (!this.isFeatureEnabled(PERF_RECORD_FEAT_NAME) && !this.isRealDevice()) {
      throw this.log.errorWithException(PERF_RECORD_SECURITY_MESSAGE);
    }
    if (isEmpty(this._perfRecorders)) {
      this.log.info('No performance recorders have been started. Doing nothing');
      return '';
    }
    const recorders = this._perfRecorders.filter((x) => x.profileName === profileName);
    if (isEmpty(recorders)) {
      throw this.log.errorWithException(
        `There are no records for performance profile '${profileName}' ` +
          `and device ${this.device.udid}. Have you started the profiling before?`,
      );
    }
    const recorder = recorders[0];
    if (!recorder) {
      throw this.log.errorWithException(
        `No recorder found for performance profile '${profileName}' and device ${this.device.udid}`,
      );
    }
    const stopTimeoutMs = parseInt(String(timeoutMs), 10);
    const resultPath = await recorder.stop(false, stopTimeoutMs > 0 ? stopTimeoutMs : undefined);
    if (!(await fs.exists(resultPath))) {
      throw this.log.errorWithException(
        `There is no ${DEFAULT_EXT} file found for performance profile '${profileName}' ` +
          `and device ${this.device.udid}. Make sure the selected profile is supported on this device`,
      );
    }
    try {
      return await encodeBase64OrUpload(resultPath, remotePath, {
        user,
        pass,
        method,
        headers,
        fileFieldName,
        formFields,
      });
    } finally {
      const recorderIndex = this._perfRecorders.indexOf(recorder);
      if (recorderIndex >= 0) {
        this._perfRecorders.splice(recorderIndex, 1);
      }
      await fs.rimraf(resultPath);
    }
  }
  return {
    startPerfRecord: (d, a) => mobileStartPerfRecord.call(d, a.timeout, a.profileName, a.pid),
    stopPerfRecord: (d, a) =>
      mobileStopPerfRecord.call(
        d,
        undefined,
        undefined,
        undefined,
        undefined,
        a.profileName,
        undefined,
        undefined,
        undefined,
        a.timeoutMs,
      ),
  };
}

export const capture = {
  ...bindings(recordscreen, ['startScreenRecording', 'stopScreenRecording']),
  ...bindings(record_audio, ['startAudioRecording', 'stopAudioRecording']),
  ...bindings(performance, ['startPerfRecord', 'stopPerfRecord']),
};
