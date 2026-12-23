// Android's back button for the harness, with React Native's rule: the newest handler goes first,
// and the first one that returns true ends it. Scripts press it with `__mcBack()`.
const handlers = [];

const BackHandler = {
  exitApp: () => undefined,
  addEventListener: (_event, handler) => {
    handlers.push(handler);
    return {
      remove: () => {
        const at = handlers.lastIndexOf(handler);
        if (at >= 0) handlers.splice(at, 1);
      },
    };
  },
};

globalThis.__mcBack = () => [...handlers].reverse().some((handler) => handler() === true);

export default BackHandler;
