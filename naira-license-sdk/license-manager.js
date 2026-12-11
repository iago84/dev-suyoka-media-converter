'use strict';

/**
 * LicenseManager — cliente de licencias para apps Electron (proceso MAIN).
 *
 * - activator():  POST /activate  -> token firmado.
 * - status():     valida el token OFFLINE (Ed25519) y, con red, llama /validate.
 * - checkUpdates(): delega en UpdateManager (ver update-manager.js).
 *
 * El renderer NUNCA ve la clave privada ni el token en claro: solo el estado
 * ({ valid, features, updates }).
 *
 * Contrato: DOCS/ARQUITECTURA.md §5-§6.
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_SERVICE_URL = 'https://license.naira-studio.com';

// Prefijo DER (SPKI) para una clave publica Ed25519 cruda de 32 bytes.
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function b64urlDecode(text) {
  return Buffer.from(String(text).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function machineId() {
  const parts = [os.hostname(), os.platform(), os.arch(), os.cpus()[0]?.model || ''];
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex');
}

function publicKeyObject(publicKeyB64) {
  const raw = b64urlDecode(publicKeyB64);
  return crypto.createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
    format: 'der',
    type: 'spki',
  });
}

/** Verifica firma Ed25519 y caducidad. Devuelve el payload o lanza Error. */
function verifyTokenOffline(token, publicKeyB64, nowSeconds = Math.floor(Date.now() / 1000)) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('token_malformed');
  const signingInput = `${parts[0]}.${parts[1]}`;
  const ok = crypto.verify(
    null,
    Buffer.from(signingInput, 'ascii'),
    publicKeyObject(publicKeyB64),
    b64urlDecode(parts[2])
  );
  if (!ok) throw new Error('bad_signature');
  const payload = JSON.parse(b64urlDecode(parts[1]).toString('utf-8'));
  if (payload.exp && Number(payload.exp) < nowSeconds) throw new Error('token_expired');
  return payload;
}

class LicenseManager {
  /**
   * @param {object} opts
   * @param {string} opts.product
   * @param {string} [opts.serviceUrl]
   * @param {string} [opts.appVersion]
   * @param {string} [opts.publicKey]   clave publica embebida (recomendado)
   * @param {string} [opts.storePath]   ruta del token (userData)
   */
  constructor(opts) {
    if (!opts || !opts.product) throw new Error('LicenseManager: product es obligatorio');
    this.product = opts.product;
    this.serviceUrl = (opts.serviceUrl || DEFAULT_SERVICE_URL).replace(/\/+$/, '');
    this.appVersion = opts.appVersion || '0.0.0';
    this.publicKey = opts.publicKey || null;
    this.storePath = opts.storePath || path.join(os.homedir(), `.naira-license-${opts.product}.json`);
    this._token = this._readToken();
  }

  _readToken() {
    try {
      return JSON.parse(fs.readFileSync(this.storePath, 'utf-8')).token || null;
    } catch (_) {
      return null;
    }
  }

  _writeToken(token) {
    this._token = token;
    try {
      fs.writeFileSync(this.storePath, JSON.stringify({ token }), { mode: 0o600 });
    } catch (_) {
      /* almacenamiento best-effort */
    }
  }

  getToken() {
    return this._token;
  }

  async _post(pathname, payload) {
    const res = await fetch(`${this.serviceUrl}/api/v1/${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = body.error || {};
      const e = new Error(err.message || `HTTP ${res.status}`);
      e.code = err.code || 'http_error';
      e.status = res.status;
      throw e;
    }
    return body;
  }

  async fetchPublicKey() {
    if (this.publicKey) return this.publicKey;
    const res = await fetch(`${this.serviceUrl}/api/v1/public-key`, { headers: { Accept: 'application/json' } });
    this.publicKey = (await res.json()).public_key;
    return this.publicKey;
  }

  async activate(licenseKey) {
    const body = await this._post('activate', {
      license_key: licenseKey,
      product: this.product,
      machine_id: machineId(),
      app_version: this.appVersion,
      platform: process.platform,
      os: os.release(),
    });
    this._writeToken(body.token);
    return { valid: true, entitlements: body.entitlements || [] };
  }

  async validate() {
    const res = await this._post('validate', {
      token: this._token,
      machine_id: machineId(),
      app_version: this.appVersion,
    });
    return { valid: res.valid, reason: res.reason, entitlements: res.entitlements || [], update: res.update };
  }

  /** Estado offline (sin red): verifica firma + caducidad del token guardado. */
  statusOffline() {
    if (!this._token) return { valid: false, reason: 'no_token' };
    if (!this.publicKey) return { valid: false, reason: 'no_public_key' };
    try {
      const payload = verifyTokenOffline(this._token, this.publicKey);
      return {
        valid: true,
        reason: 'ok',
        features: payload.feat || [],
        updatesUntil: payload.upd_until || null,
        minVersion: payload.min_ver || '',
      };
    } catch (err) {
      return { valid: false, reason: err.message };
    }
  }
}

module.exports = { LicenseManager, verifyTokenOffline, machineId, DEFAULT_SERVICE_URL };
