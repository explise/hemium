// Entry point for the two isolated idle-timeout cleanup tests. The child
// runs the upstream inline script with the same adapter as the parent.
import {execFileSync} from 'node:child_process';
import {baseDriver} from '../../base.mjs';

function invoke(group, name, ...args) {
  const input = JSON.stringify({group, name, args});
  const result = JSON.parse(execFileSync(process.env.HEMIUM_UNIT_API, [input], {
    encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'pipe'],
  }));
  if (result.status !== 200) throw new Error(JSON.stringify(result));
  return result.value;
}

export class BaseDriver extends baseDriver(invoke, {}, {keepAlive: true}) {
  constructor(...args) {
    super(...args);
    this.eventEmitter.on('warn', message => console.error(message));
  }
}
