// Delivers every message between the page and the main process late, by
// LEARNX_E2E_MESSAGE_DELAY milliseconds each way, in the order it was sent
// (fixtures.ts loads it before the app's own code). Playwright talks to the
// page and to the main process over connections of its own, so nothing orders
// what a test does there with the app's messages. A test that has the main
// process tell the page something, and goes on without waiting for the page to
// know, passes as long as the message happens to win the race: late, it loses
// every time.
import { app, ipcMain } from 'electron';

const delay = Number(process.env.LEARNX_E2E_MESSAGE_DELAY);

/** What the page sent that the main process hasn't got yet, oldest first. */
const waiting: (() => void)[] = [];
const deliverNext = () => waiting.shift()?.();
const deliverLater = (deliver: () => void) => {
  waiting.push(deliver);
  setTimeout(deliverNext, delay);
};

const on = ipcMain.on.bind(ipcMain);
ipcMain.on = (channel, listener) =>
  on(channel, (event, ...args) => {
    // The page blocks on a synchronous message's answer, and what it sent
    // before still comes first.
    if ('returnValue' in event) {
      while (waiting.length > 0) {
        deliverNext();
      }
      listener(event, ...args);
    } else {
      deliverLater(() => listener(event, ...args));
    }
  });

const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) =>
  handle(
    channel,
    (event, ...args) =>
      new Promise((resolve, reject) => {
        deliverLater(() => {
          Promise.resolve()
            .then(() => listener(event, ...args))
            .then(
              answer => setTimeout(resolve, delay, answer),
              error => setTimeout(reject, delay, error),
            );
        });
      }),
  );

app.on('web-contents-created', (_event, contents) => {
  const send = contents.send.bind(contents);
  contents.send = (channel, ...args) => {
    setTimeout(() => {
      if (!contents.isDestroyed()) {
        send(channel, ...args);
      }
    }, delay);
  };
});
