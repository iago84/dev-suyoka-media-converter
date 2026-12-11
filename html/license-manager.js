'use strict';

const LicenseManager = {
  appId: null,
  appName: null,

  config(appId, appName) {
    this.appId = appId;
    this.appName = appName;
  },

  async activate(rawKey) {
    if (!rawKey || String(rawKey).trim().length < 10) {
      return { success: false, error: 'Ingresa un cÃ³digo de licencia vÃ¡lido.' };
    }
    const result = await window.suyoka.license.activate(String(rawKey).trim());
    if (result.success) {
      return { success: true, valid: true, entitlements: result.entitlements || [] };
    }
    return { success: false, error: result.error || 'Error activando la licencia.' };
  },

  async validate() {
    const result = await window.suyoka.license.validate();
    return {
      valid: result.valid === true,
      error: result.valid === true ? null : (result.reason || 'Licencia no vÃ¡lida.'),
      features: result.features || [],
      source: result.source || 'unknown',
    };
  },

  async statusOffline() {
    return await window.suyoka.license.statusOffline();
  },

  async getToken() {
    const result = await window.suyoka.license.getToken();
    return result && result.token ? result.token : null;
  },

  async getLicenses() {
    const status = await this.statusOffline();
    if (!status.valid) return [];
    return [{
      key: 'ACTIVADA',
      appName: this.appName || 'App',
      type: 'perpetual',
      activatedAt: new Date().toISOString(),
      expiresAt: status.updatesUntil || null,
      status: 'active',
      deviceId: 'device',
    }];
  },

  isExpired(license) {
    if (!license || !license.expiresAt) return false;
    return new Date(license.expiresAt) < new Date();
  },

  async revoke() {
    return { success: true };
  },
};

window.LicenseManager = LicenseManager;
