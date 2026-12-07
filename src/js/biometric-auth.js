/* Shared bridge for Android's system biometric prompt.
 * No biometric data is exposed to JavaScript; only a success/failure result is dispatched.
 */
(function () {
  'use strict';
  const VALID_PURPOSES = ['app-lock', 'developer-console'];

  function nativeBridge() {
    return window.GarajimNative || null;
  }

  window.garajimBiometricAvailable = function () {
    const native = nativeBridge();
    try {
      return !!(native && typeof native.isBiometricAvailable === 'function' && native.isBiometricAvailable());
    } catch (error) {
      return false;
    }
  };

  window.garajimBiometricEnabled = function (purpose) {
    if (!VALID_PURPOSES.includes(purpose)) return false;
    const native = nativeBridge();
    try {
      return !!(native && typeof native.isBiometricEnabled === 'function' && native.isBiometricEnabled(purpose));
    } catch (error) {
      return false;
    }
  };

  window.garajimStartBiometric = function (purpose, enableOnSuccess) {
    if (!VALID_PURPOSES.includes(purpose)) return false;
    const native = nativeBridge();
    if (!native || typeof native.authenticateBiometric !== 'function' || !window.garajimBiometricAvailable()) {
      return false;
    }
    try {
      native.authenticateBiometric(purpose, !!enableOnSuccess);
      return true;
    } catch (error) {
      return false;
    }
  };

  window.garajimDisableBiometric = function (purpose) {
    if (!VALID_PURPOSES.includes(purpose)) return false;
    const native = nativeBridge();
    if (!native || typeof native.disableBiometric !== 'function') return false;
    try {
      native.disableBiometric(purpose);
      return true;
    } catch (error) {
      return false;
    }
  };

  window.garajimBiometricResult = function (purpose, success, message) {
    if (!VALID_PURPOSES.includes(purpose)) return;
    const detail = { purpose: purpose, success: !!success, message: String(message || '') };
    try {
      window.dispatchEvent(new CustomEvent('garajim:biometric-result', { detail: detail }));
    } catch (error) {
      const event = document.createEvent('CustomEvent');
      event.initCustomEvent('garajim:biometric-result', false, false, detail);
      window.dispatchEvent(event);
    }
  };
})();
