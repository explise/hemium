// A loader identifies a pinned installation. Session state stays on the driver.
export function bindings(factory, names) {
  const cache = new WeakMap();
  return Object.fromEntries(
    names.map((name) => [
      name,
      async (driver, options, load) => {
        if (!cache.has(load)) cache.set(load, factory(load));
        const handlers = await cache.get(load);
        return handlers[name](driver, options);
      },
    ]),
  );
}
