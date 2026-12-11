'use strict';

/**
 * UpdateManager — sistema de actualización del servicio de licencias NAIRA.
 *
 * Dos modos:
 *   - 'inapp'  : descarga/instala vía electron-updater (si está disponible).
 *   - 'notify' : muestra "Actualización disponible" con enlace de descarga.
 *
 * Se ejecuta en el proceso MAIN (nunca en el renderer).
 * Contrato: GET /api/v1/releases/latest  (ver DOCS/ACTUALIZACIONES.md).
 */

const PLATFORM = { win32: 'win', darwin: 'mac', linux: 'linux' };

const TEXTS = {
  es: {
    title: 'Actualización disponible',
    requiredTitle: 'Actualización necesaria',
    locked: 'Hay una versión nueva, pero tu plan de actualizaciones ha caducado. Renueva para instalarla.',
    later: 'Más tarde',
    download: 'Descargar',
    updateNow: 'Actualizar ahora',
    notes: 'Novedades',
  },
  en: {
    title: 'Update available',
    requiredTitle: 'Update required',
    locked: 'A newer version exists, but your update plan has expired. Renew to install it.',
    later: 'Later',
    download: 'Download',
    updateNow: 'Update now',
    notes: "What's new",
  },
};

function compareVersions(a, b) {
  const pa = String(a).split('+')[0].split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('+')[0].split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  const ra = String(a).includes('-');
  const rb = String(b).includes('-');
  if (ra && !rb) return -1;
  if (!ra && rb) return 1;
  if (String(a) === String(b)) return 0;
  return String(a) < String(b) ? -1 : 1;
}

class UpdateManager {
  /**
   * @param {object} opts
   * @param {string} opts.product          slug del producto (p. ej. 'suyoka-pdf-toolkit')
   * @param {string} opts.currentVersion   versión actual de la app (semver)
   * @param {'inapp'|'notify'} [opts.mode='notify']
   * @param {string} [opts.serviceUrl]     base del servicio de licencias
   * @param {string} [opts.channel='stable']
   * @param {string} [opts.arch]           x64 | arm64
   * @param {() => string} [opts.getLicenseToken] token de licencia (del SDK de licencias)
   * @param {'es'|'en'} [opts.locale='es']
   * @param {(state: object) => void} [opts.onState]
   */
  constructor(opts) {
    if (!opts || !opts.product || !opts.currentVersion) {
      throw new Error('UpdateManager: product y currentVersion son obligatorios');
    }
    this.product = opts.product;
    this.currentVersion = opts.currentVersion;
    this.mode = opts.mode || 'notify';
    this.serviceUrl = (opts.serviceUrl || process.env.NAIRA_LICENSE_URL || 'https://license.naira-studio.com').replace(/\/+$/, '');
    this.channel = opts.channel || 'stable';
    this.arch = opts.arch || process.arch.replace('x64', 'x64').replace('arm64', 'arm64');
    this.getLicenseToken = opts.getLicenseToken || (() => null);
    this.locale = TEXTS[opts.locale] ? opts.locale : 'es';
    this.onState = opts.onState || (() => {});
  }

  platform() {
    return PLATFORM[process.platform] || 'linux';
  }

  _url() {
    const q = new URLSearchParams({
      product: this.product,
      channel: this.channel,
      platform: this.platform(),
      arch: this.arch,
      current: this.currentVersion,
    });
    return `${this.serviceUrl}/api/v1/releases/latest?${q.toString()}`;
  }

  /** Consulta el servicio. Nunca lanza: en error devuelve { state: 'error' }. */
  async fetchLatest() {
    try {
      const headers = { Accept: 'application/json' };
      const token = this.getLicenseToken && this.getLicenseToken();
      if (token) headers['X-License-Token'] = token;
      const res = await fetch(this._url(), { headers });
      if (!res.ok) return { state: 'error', httpStatus: res.status };
      return { state: 'ok', data: await res.json() };
    } catch (err) {
      return { state: 'error', error: String(err && err.message ? err.message : err) };
    }
  }

  /** Decide el estado lógico a partir de la respuesta. */
  decide(data) {
    const latest = data && data.latest;
    if (!latest || !data.update_available) return { state: 'up-to-date', data };
    if (data.update_required || latest.mandatory) return { state: 'required', data };
    if (data.entitled === false) return { state: 'available-locked', data };
    return { state: 'available', data };
  }

  /** Comprueba y actúa (modo in-app si procede, o aviso/diálogo). */
  async check() {
    const res = await this.fetchLatest();
    let decision;
    if (res.state === 'error') {
      decision = { state: 'error', error: res.error, httpStatus: res.httpStatus };
    } else {
      decision = this.decide(res.data);
    }
    this.onState(decision);

    if (decision.state === 'available' && this.mode === 'inapp') {
      const ok = await this._autoUpdate();
      if (ok) return decision;
    }
    if (decision.state === 'required' || decision.state === 'available' || decision.state === 'available-locked') {
      await this._notify(decision);
    }
    return decision;
  }

  _artifact(data) {
    const arts = (data.latest && data.latest.artifacts) || [];
    const p = this.platform();
    return arts.find((a) => a.platform === p) || arts[0] || null;
  }

  async _autoUpdate() {
    let autoUpdater;
    try {
      ({ autoUpdater } = require('electron-updater'));
    } catch (_) {
      return false; // no instalado → cae al aviso
    }
    try {
      autoUpdater.setFeedURL({ provider: 'generic', url: `${this.serviceUrl}/api/v1/releases/${this.product}/${this.channel}` });
      await autoUpdater.checkForUpdatesAndNotify();
      return true;
    } catch (_) {
      return false;
    }
  }

  async _notify(decision) {
    const { dialog, shell } = require('electron');
    const t = TEXTS[this.locale];
    const latest = decision.data.latest;
    const art = this._artifact(decision.data);
    const required = decision.state === 'required';
    const locked = decision.state === 'available-locked';

    const detail = [
      `${this.currentVersion}  →  ${latest.version}`,
      '',
      latest.changelog_md || '',
      locked ? `\n${t.locked}` : '',
    ].join('\n');

    const buttons = locked ? [t.later] : required ? [t.updateNow] : [t.download, t.later];

    const { response } = await dialog.showMessageBox({
      type: required ? 'warning' : 'info',
      title: required ? t.requiredTitle : t.title,
      message: required ? t.requiredTitle : t.title,
      detail,
      buttons,
      defaultId: 0,
      cancelId: buttons.length - 1,
      noLink: true,
    });

    if (!locked && response === 0 && art && art.url) {
      await shell.openExternal(art.url);
    }
  }
}

module.exports = { UpdateManager, compareVersions };
