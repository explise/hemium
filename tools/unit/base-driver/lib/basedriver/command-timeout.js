// Each query-qualified import instantiates a new copy. Both address the
// same native driver state through this symbol, including during callbacks.
export const native = Symbol.for('hemium:unit-driver-api');

export function hasRunningCommands(driver) {
  return driver[native]('events', 'hasRunningCommands', driver.state);
}

export async function runWithCommandTimeout(driver, command, {restart = true} = {}) {
  driver.state = driver[native]('base', 'beginCommand', driver.state);
  try {
    await driver.clearNewCommandTimeout();
    return await command();
  } finally {
    const resume = typeof restart === 'function' ? restart() : restart;
    driver.state = driver[native]('base', 'finishCommand', driver.state, Date.now(), resume);
    const deadline = driver.state.commandDeadline;
    if (deadline != null) await driver.startNewCommandTimeout(deadline);
  }
}
