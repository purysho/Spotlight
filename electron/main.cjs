'use strict';

const { app, BrowserWindow, ipcMain, net, protocol, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP_SCHEME = 'app';
const APP_HOST = 'spotlight';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const PROJECTOR_HASH = '#/projector';
const EXTERNAL_HOSTS = new Set(['github.com', 'purysho.github.io']);
const SMOKE = process.argv.includes('--smoke');
const DEV_URL = process.env.SPOTLIGHT_DEV_URL;
const DIST_ROOT = path.join(__dirname, '..', 'dist');

let mainWindow = null;
let projectorWindow = null;

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

app.enableSandbox();

function isTrustedUrl(raw) {
  try {
    const url = new URL(raw);
    if (DEV_URL) return url.origin === new URL(DEV_URL).origin;
    return url.protocol === `${APP_SCHEME}:` && url.host === APP_HOST;
  } catch {
    return false;
  }
}

function isAllowedExternal(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && EXTERNAL_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

function resolveDistFile(requestUrl) {
  const url = new URL(requestUrl);
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST) return null;
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  const target = path.normalize(path.join(DIST_ROOT, pathname));
  if (target !== DIST_ROOT && !target.startsWith(DIST_ROOT + path.sep)) return null;
  // Hash routing uses one HTML entry point; unknown extensionless paths fall back to it.
  if (!path.extname(target)) return path.join(DIST_ROOT, 'index.html');
  return target;
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    const target = resolveDistFile(request.url);
    if (!target) return new Response('Not found', { status: 404 });
    try {
      const response = await net.fetch(pathToFileURL(target).toString());
      const headers = new Headers(response.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(response.body, { status: response.status, headers });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

function hardenWebContents(contents) {
  contents.on('will-navigate', (event, url) => {
    if (!isTrustedUrl(url)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(APP_ORIGIN) || (DEV_URL && isTrustedUrl(url))) {
      if (url.includes(PROJECTOR_HASH)) openProjector();
      return { action: 'deny' };
    }
    if (isAllowedExternal(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
}

function securePreferences(preload) {
  return {
    preload,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    spellcheck: false,
  };
}

function appEntryUrl() {
  return DEV_URL || `${APP_ORIGIN}/index.html`;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#FAF7EF',
    title: 'Spotlight',
    autoHideMenuBar: true,
    webPreferences: securePreferences(path.join(__dirname, 'preload.cjs')),
  });
  hardenWebContents(mainWindow.webContents);
  mainWindow.once('ready-to-show', () => mainWindow && mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
    if (projectorWindow && !projectorWindow.isDestroyed()) projectorWindow.close();
  });
  mainWindow.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (SMOKE && isMainFrame) {
      console.error(`SMOKE_FAIL load ${code} ${description} ${url}`);
      app.exit(1);
    }
  });
  void mainWindow.loadURL(appEntryUrl());
  if (SMOKE) runSmokeCheck(mainWindow);
}

function createProjectorWindow() {
  if (projectorWindow && !projectorWindow.isDestroyed()) {
    projectorWindow.show();
    projectorWindow.focus();
    return projectorWindow;
  }
  projectorWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 640,
    minHeight: 360,
    show: false,
    backgroundColor: '#18283D',
    title: 'Spotlight — Projector',
    autoHideMenuBar: true,
    fullscreenable: true,
    webPreferences: securePreferences(undefined),
  });
  hardenWebContents(projectorWindow.webContents);
  projectorWindow.once('ready-to-show', () => projectorWindow && projectorWindow.show());
  projectorWindow.on('closed', () => {
    projectorWindow = null;
  });
  void projectorWindow.loadURL(`${appEntryUrl()}${PROJECTOR_HASH}`);
  return projectorWindow;
}

function openProjector() {
  createProjectorWindow();
}

function runSmokeCheck(window) {
  const timeout = setTimeout(() => {
    console.error('SMOKE_FAIL timeout');
    app.exit(1);
  }, 25_000);
  window.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const result = await window.webContents.executeJavaScript(
        `({ title: document.title, heading: document.querySelector('h1')?.textContent || '', bridge: Boolean(window.spotlightDesktop && window.spotlightDesktop.isDesktop), protocol: location.protocol, href: location.href, hasNode: typeof window.require !== 'undefined' || typeof window.process !== 'undefined' })`,
      );
      const ok = result.bridge && result.heading.length > 0 && result.protocol === 'app:' && !result.hasNode;
      clearTimeout(timeout);
      if (ok) {
        console.log(`SMOKE_OK ${JSON.stringify(result)}`);
        app.exit(0);
      } else {
        console.error(`SMOKE_FAIL ${JSON.stringify(result)}`);
        app.exit(1);
      }
    } catch (error) {
      clearTimeout(timeout);
      console.error(`SMOKE_FAIL ${String(error)}`);
      app.exit(1);
    }
  });
}

ipcMain.on('spotlight:open-projector', (event) => {
  if (!isTrustedUrl(event.senderFrame && event.senderFrame.url)) return;
  openProjector();
});

ipcMain.on('spotlight:open-external', (event, rawUrl) => {
  if (!isTrustedUrl(event.senderFrame && event.senderFrame.url)) return;
  if (typeof rawUrl === 'string' && isAllowedExternal(rawUrl)) void shell.openExternal(rawUrl);
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  app.whenReady().then(() => {
    registerAppProtocol();
    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
