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
const deliverAll = () => {
  while (waiting.length > 0) {
    deliverNext();
  }
};
const deliverLater = (sender: Electron.WebContents, deliver: () => void) => {
  waiting.push(() => {
    // Electron drops what a page sent once the page is gone. Delivered
    // anyway, it throws in the app's handler, and Electron's dialog about
    // that keeps the app from quitting.
    if (!sender.isDestroyed()) {
      deliver();
    }
  });
  setTimeout(deliverNext, delay);
};

// What a page sent before its window closes still arrives first, such as a
// setting it just saved.
app.on('browser-window-created', (_event, win) => {
  win.on('close', deliverAll);
});

const on = ipcMain.on.bind(ipcMain);
ipcMain.on = (channel, listener) =>
  on(channel, (event, ...args) => {
    const { sender } = event;
    // The page blocks on a synchronous message's answer, and what it sent
    // before still comes first.
    if ('returnValue' in event) {
      deliverAll();
      listener(event, ...args);
    } else {
      deliverLater(sender, () => listener(event, ...args));
    }
  });

const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) =>
  handle(
    channel,
    (event, ...args) =>
      new Promise((resolve, reject) => {
        deliverLater(event.sender, () => {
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
