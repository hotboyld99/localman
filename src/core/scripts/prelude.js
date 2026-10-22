/*
 * Runs inside the QuickJS sandbox before every user script. Plain ES2020, no imports, no host calls:
 * input arrives as JSON in globalThis.__input, results are read back from globalThis.__output.
 * Provides a Postman-compatible `pm` object plus the simplified `test` / `expect` / `response` API.
 */
(function () {
  'use strict';
  var input = globalThis.__input;
  var out = {
    logs: [],
    tests: [],
    pending: 0,
    mutations: { environment: {}, collection: {}, global: {} },
    request: null,
    // { local, environment, collection, global } of strings; returned to chain the next script.
    variables: input.variables,
  };
  globalThis.__output = out;
  var vars = out.variables;

  var MAX_LOGS = 500;
  function format(v) {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return v.name + ': ' + v.message;
    try {
      var s = JSON.stringify(v, null, 2);
      return s === undefined ? String(v) : s;
    } catch {
      return String(v);
    }
  }
  function log(level) {
    return function () {
      if (out.logs.length >= MAX_LOGS) return;
      var parts = [];
      for (var i = 0; i < arguments.length; i++) parts.push(format(arguments[i]));
      out.logs.push({ level: level, message: parts.join(' ').slice(0, 10000) });
    };
  }
  globalThis.console = { log: log('log'), info: log('info'), debug: log('log'), warn: log('warn'), error: log('error') };

  // ---- random helpers (Math.random based: fine for test data, not for secrets) ----
  function randomInt(max) {
    return Math.floor(Math.random() * max);
  }
  function uuid() {
    var hex = '0123456789abcdef';
    var s = '';
    for (var i = 0; i < 36; i++) {
      if (i === 8 || i === 13 || i === 18 || i === 23) s += '-';
      else if (i === 14) s += '4';
      else if (i === 19) s += hex[(randomInt(16) & 0x3) | 0x8];
      else s += hex[randomInt(16)];
    }
    return s;
  }
  globalThis.crypto = {
    randomUUID: uuid,
    getRandomValues: function (arr) {
      for (var i = 0; i < arr.length; i++) arr[i] = randomInt(256);
      return arr;
    },
  };

  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  globalThis.btoa = function (str) {
    str = String(str);
    var outStr = '';
    for (var i = 0; i < str.length; i += 3) {
      var a = str.charCodeAt(i), b = str.charCodeAt(i + 1), c = str.charCodeAt(i + 2);
      if (a > 255 || b > 255 || c > 255) throw new Error('btoa: string contains characters outside of Latin1');
      var n = (a << 16) | ((b || 0) << 8) | (c || 0);
      outStr += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (isNaN(b) ? '=' : B64[(n >> 6) & 63]) + (isNaN(c) ? '=' : B64[n & 63]);
    }
    return outStr;
  };
  globalThis.atob = function (str) {
    str = String(str).replace(/=+$/, '');
    var outStr = '';
    for (var i = 0, bits = 0, acc = 0; i < str.length; i++) {
      var v = B64.indexOf(str[i]);
      if (v < 0) throw new Error('atob: invalid base64');
      acc = (acc << 6) | v;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        outStr += String.fromCharCode((acc >> bits) & 255);
      }
    }
    return outStr;
  };

  var FIRST = ['John', 'Jane', 'Alex', 'Maria', 'Linh', 'Minh', 'Sam', 'Chris'];
  var LAST = ['Smith', 'Nguyen', 'Garcia', 'Tran', 'Brown', 'Le', 'Johnson', 'Pham'];
  function pick(list) {
    return list[randomInt(list.length)];
  }
  // Same names as core/variables/dynamic-variables.ts (a test keeps them in sync).
  var DYNAMIC = {
    $timestamp: function () { return String(Math.floor(Date.now() / 1000)); },
    $isoTimestamp: function () { return new Date().toISOString(); },
    $randomUUID: uuid,
    $guid: uuid,
    $randomInt: function () { return String(randomInt(1001)); },
    $randomBoolean: function () { return String(Math.random() < 0.5); },
    $randomAlphaNumeric: function () { return pick('abcdefghijklmnopqrstuvwxyz0123456789'.split('')); },
    $randomFirstName: function () { return pick(FIRST); },
    $randomLastName: function () { return pick(LAST); },
    $randomEmail: function () {
      return pick(FIRST).toLowerCase() + '.' + pick(LAST).toLowerCase() + randomInt(1000) + '@example.com';
    },
  };

  // ---- variables ----
  function toStored(v) {
    if (v === undefined || v === null) return '';
    return typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  function lookup(name) {
    var order = ['local', 'environment', 'collection', 'global'];
    for (var i = 0; i < order.length; i++) {
      var scope = vars[order[i]];
      if (Object.prototype.hasOwnProperty.call(scope, name)) return scope[name];
    }
    return undefined;
  }
  function replaceIn(text, depth) {
    depth = depth || 0;
    return String(text).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, function (match, name) {
      if (DYNAMIC[name]) return DYNAMIC[name]();
      var v = lookup(name);
      if (v === undefined) return match;
      return depth < 10 && v.indexOf('{{') >= 0 ? replaceIn(v, depth + 1) : v;
    });
  }
  function scope(name, persisted) {
    var data = vars[name];
    function record(key, value) {
      if (persisted) out.mutations[name][key] = value;
    }
    return {
      get: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : undefined; },
      set: function (key, value) {
        if (typeof key !== 'string' || !key) throw new Error('Variable name must be a non-empty string');
        if (name === 'environment' && !input.hasEnvironment) {
          console.warn('pm.environment.set("' + key + '") ignored: no active environment');
          return;
        }
        data[key] = toStored(value);
        record(key, data[key]);
      },
      unset: function (key) {
        delete data[key];
        record(key, null);
      },
      has: function (key) { return Object.prototype.hasOwnProperty.call(data, key); },
      clear: function () {
        for (var key in data) this.unset(key);
      },
      toObject: function () { return Object.assign({}, data); },
      replaceIn: replaceIn,
    };
  }

  // ---- assertions (chai subset + jest-style matchers) ----
  function isDeepEqual(a, b) {
    if (a === b) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a !== a && b !== b;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var i = 0; i < ka.length; i++) if (!isDeepEqual(a[ka[i]], b[ka[i]])) return false;
    return true;
  }
  function show(v) {
    try {
      var s = JSON.stringify(v);
      return s === undefined ? String(v) : s;
    } catch {
      return String(v);
    }
  }
  function AssertionError(message) {
    var e = new Error(message);
    e.name = 'AssertionError';
    return e;
  }
  function Assertion(actual) {
    this.actual = actual;
    this.negate = false;
    this.deepFlag = false;
  }
  var P = Assertion.prototype;
  P.check = function (ok, message, negatedMessage) {
    if (this.negate ? ok : !ok) throw AssertionError(this.negate ? negatedMessage : message);
    return this;
  };
  ['to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same', 'does', 'still'].forEach(function (w) {
    Object.defineProperty(P, w, { get: function () { return this; } });
  });
  Object.defineProperty(P, 'not', { get: function () { this.negate = !this.negate; return this; } });
  Object.defineProperty(P, 'deep', { get: function () { this.deepFlag = true; return this; } });
  function flag(name, test, what) {
    Object.defineProperty(P, name, {
      get: function () {
        return this.check(test(this.actual), 'expected ' + show(this.actual) + ' to be ' + what, 'expected ' + show(this.actual) + ' not to be ' + what);
      },
    });
  }
  flag('ok', function (v) { return !!v; }, 'truthy');
  flag('true', function (v) { return v === true; }, 'true');
  flag('false', function (v) { return v === false; }, 'false');
  flag('null', function (v) { return v === null; }, 'null');
  flag('undefined', function (v) { return v === undefined; }, 'undefined');
  flag('NaN', function (v) { return v !== v; }, 'NaN');
  flag('exist', function (v) { return v !== null && v !== undefined; }, 'defined');
  flag('empty', function (v) {
    if (typeof v === 'string' || Array.isArray(v)) return v.length === 0;
    return v !== null && typeof v === 'object' && Object.keys(v).length === 0;
  }, 'empty');
  P.equal = P.equals = P.eq = function (v) {
    var ok = this.deepFlag ? isDeepEqual(this.actual, v) : this.actual === v;
    return this.check(ok, 'expected ' + show(this.actual) + ' to equal ' + show(v), 'expected ' + show(this.actual) + ' not to equal ' + show(v));
  };
  P.eql = function (v) {
    return this.check(isDeepEqual(this.actual, v), 'expected ' + show(this.actual) + ' to deeply equal ' + show(v), 'expected ' + show(this.actual) + ' not to deeply equal ' + show(v));
  };
  P.include = P.includes = P.contain = P.contains = function (v) {
    var a = this.actual;
    var ok;
    if (typeof a === 'string') ok = a.indexOf(v) >= 0;
    else if (Array.isArray(a)) ok = a.some(function (x) { return isDeepEqual(x, v); });
    else if (a && typeof a === 'object' && v && typeof v === 'object') ok = Object.keys(v).every(function (k) { return isDeepEqual(a[k], v[k]); });
    else ok = false;
    return this.check(ok, 'expected ' + show(a) + ' to include ' + show(v), 'expected ' + show(a) + ' not to include ' + show(v));
  };
  P.property = function (name, value) {
    var a = this.actual;
    var has = a !== null && a !== undefined && name in Object(a);
    if (arguments.length < 2) return this.check(has, 'expected ' + show(a) + ' to have property ' + show(name), 'expected ' + show(a) + ' not to have property ' + show(name));
    return this.check(has && isDeepEqual(a[name], value), 'expected property ' + show(name) + ' to equal ' + show(value) + ' but got ' + show(has ? a[name] : undefined), 'expected property ' + show(name) + ' not to equal ' + show(value));
  };
  P.a = P.an = function (type) {
    var a = this.actual;
    var t = a === null ? 'null' : Array.isArray(a) ? 'array' : typeof a;
    return this.check(t === String(type).toLowerCase(), 'expected ' + show(a) + ' to be a ' + type, 'expected ' + show(a) + ' not to be a ' + type);
  };
  P.above = P.greaterThan = P.gt = function (n) {
    return this.check(this.actual > n, 'expected ' + show(this.actual) + ' to be above ' + n, 'expected ' + show(this.actual) + ' to be at most ' + n);
  };
  P.below = P.lessThan = P.lt = function (n) {
    return this.check(this.actual < n, 'expected ' + show(this.actual) + ' to be below ' + n, 'expected ' + show(this.actual) + ' to be at least ' + n);
  };
  P.least = P.gte = function (n) {
    return this.check(this.actual >= n, 'expected ' + show(this.actual) + ' to be at least ' + n, 'expected ' + show(this.actual) + ' to be below ' + n);
  };
  P.most = P.lte = function (n) {
    return this.check(this.actual <= n, 'expected ' + show(this.actual) + ' to be at most ' + n, 'expected ' + show(this.actual) + ' to be above ' + n);
  };
  P.lengthOf = P.length = function (n) {
    var len = this.actual === null || this.actual === undefined ? undefined : this.actual.length;
    return this.check(len === n, 'expected length ' + n + ' but got ' + len, 'expected length not to be ' + n);
  };
  P.match = function (re) {
    return this.check(re.test(String(this.actual)), 'expected ' + show(this.actual) + ' to match ' + re, 'expected ' + show(this.actual) + ' not to match ' + re);
  };
  P.oneOf = function (list) {
    return this.check(list.indexOf(this.actual) >= 0, 'expected ' + show(this.actual) + ' to be one of ' + show(list), 'expected ' + show(this.actual) + ' not to be one of ' + show(list));
  };
  // jest-style (simplified API)
  P.toBe = function (v) { return this.check(this.actual === v, 'expected ' + show(this.actual) + ' to be ' + show(v), 'expected ' + show(this.actual) + ' not to be ' + show(v)); };
  P.toEqual = function (v) { return this.eql(v); };
  P.toBeDefined = function () { return this.check(this.actual !== undefined, 'expected value to be defined', 'expected value to be undefined'); };
  P.toBeUndefined = function () { return this.check(this.actual === undefined, 'expected ' + show(this.actual) + ' to be undefined', 'expected value to be defined'); };
  P.toBeNull = function () { return this.check(this.actual === null, 'expected ' + show(this.actual) + ' to be null', 'expected value not to be null'); };
  P.toBeTruthy = function () { return this.check(!!this.actual, 'expected ' + show(this.actual) + ' to be truthy', 'expected ' + show(this.actual) + ' to be falsy'); };
  P.toBeFalsy = function () { return this.check(!this.actual, 'expected ' + show(this.actual) + ' to be falsy', 'expected ' + show(this.actual) + ' to be truthy'); };
  P.toContain = function (v) { return this.include(v); };
  P.toHaveProperty = function () { return this.property.apply(this, arguments); };
  P.toHaveLength = function (n) { return this.lengthOf(n); };
  P.toMatch = function (re) { return this.match(typeof re === 'string' ? new RegExp(re) : re); };
  P.toBeGreaterThan = function (n) { return this.above(n); };
  P.toBeLessThan = function (n) { return this.below(n); };
  P.toBeGreaterThanOrEqual = function (n) { return this.least(n); };
  P.toBeLessThanOrEqual = function (n) { return this.most(n); };

  function expect(actual) {
    return new Assertion(actual);
  }

  function test(name, fn) {
    var entry = { name: String(name), passed: true };
    out.tests.push(entry);
    try {
      var result = typeof fn === 'function' ? fn() : undefined;
      if (result && typeof result.then === 'function') {
        out.pending++;
        result.then(
          function () { out.pending--; },
          function (e) {
            out.pending--;
            entry.passed = false;
            entry.error = e && e.message ? e.message : String(e);
          },
        );
      }
    } catch (e) {
      entry.passed = false;
      entry.error = e && e.message ? e.message : String(e);
    }
  }
  test.skip = function (name) {
    out.tests.push({ name: String(name) + ' (skipped)', passed: true });
  };

  // ---- request ----
  var req = input.request;
  function headerIndex(name) {
    var lower = String(name).toLowerCase();
    for (var i = 0; i < req.headers.length; i++) if (req.headers[i].key.toLowerCase() === lower) return i;
    return -1;
  }
  function touchRequest() {
    if (input.phase === 'prerequest') out.request = req;
  }
  var request = {
    get method() { return req.method; },
    set method(m) { req.method = String(m).toUpperCase(); touchRequest(); },
    url: {
      toString: function () { return req.url; },
      update: function (u) { req.url = String(u); touchRequest(); },
    },
    headers: {
      get: function (name) { var i = headerIndex(name); return i < 0 ? undefined : req.headers[i].value; },
      has: function (name) { return headerIndex(name) >= 0; },
      add: function (h) { req.headers.push({ key: String(h.key), value: toStored(h.value) }); touchRequest(); },
      upsert: function (h) {
        var i = headerIndex(h.key);
        if (i < 0) req.headers.push({ key: String(h.key), value: toStored(h.value) });
        else req.headers[i].value = toStored(h.value);
        touchRequest();
      },
      remove: function (name) {
        var i = headerIndex(name);
        if (i >= 0) req.headers.splice(i, 1);
        touchRequest();
      },
      toObject: function () {
        var o = {};
        req.headers.forEach(function (h) { o[h.key] = h.value; });
        return o;
      },
    },
    body: {
      get raw() { return req.body; },
      set raw(v) { req.body = toStored(v); touchRequest(); },
    },
  };

  // ---- response (post-response scripts only) ----
  var res = input.response;
  var response;
  if (res) {
    var headerObj = {};
    res.headers.forEach(function (h) { headerObj[h.key.toLowerCase()] = h.value; });
    var parsed;
    var json = function () {
      if (parsed === undefined) {
        try {
          parsed = { value: JSON.parse(res.body) };
        } catch (e) {
          throw new Error('Response body is not valid JSON: ' + e.message);
        }
      }
      return parsed.value;
    };
    var have = {
      status: function (code) {
        if (typeof code === 'string') return expect(res.statusText).to.equal(code);
        return new Assertion(res.code).check(res.code === code, 'expected response to have status code ' + code + ' but got ' + res.code, 'expected response not to have status code ' + code);
      },
      header: function (name, value) {
        var v = headerObj[String(name).toLowerCase()];
        new Assertion(v).check(v !== undefined, 'expected response to have header ' + name, 'expected response not to have header ' + name);
        if (arguments.length > 1) expect(v).to.equal(value);
      },
      body: function (text) {
        if (arguments.length) expect(res.body).to.equal(text);
        else new Assertion(res.body).check(res.body.length > 0, 'expected response to have a body', 'expected response to have no body');
      },
      jsonBody: function (path) {
        var value = json();
        if (path !== undefined) expect(value).to.have.property(path);
      },
    };
    var be = {};
    Object.defineProperty(be, 'ok', { get: function () { new Assertion(res.code).check(res.code >= 200 && res.code < 300, 'expected response to be 2xx but got ' + res.code, 'expected response not to be 2xx'); return be; } });
    Object.defineProperty(be, 'success', Object.getOwnPropertyDescriptor(be, 'ok'));
    Object.defineProperty(be, 'error', { get: function () { new Assertion(res.code).check(res.code >= 400, 'expected response to be an error but got ' + res.code, 'expected response not to be an error'); return be; } });
    Object.defineProperty(be, 'json', { get: function () { json(); return be; } });
    response = {
      code: res.code,
      status: res.statusText,
      responseTime: res.time,
      responseSize: res.size,
      headers: {
        get: function (name) { return headerObj[String(name).toLowerCase()]; },
        has: function (name) { return Object.prototype.hasOwnProperty.call(headerObj, String(name).toLowerCase()); },
        toObject: function () { return Object.assign({}, headerObj); },
      },
      text: function () { return res.body; },
      json: json,
      to: { have: have, be: be },
    };
  }

  var environmentScope = scope('environment', true);
  environmentScope.name = input.environmentName;
  var pm = {
    info: { eventName: input.phase, requestName: input.info.requestName, requestId: input.info.requestId },
    environment: environmentScope,
    collectionVariables: scope('collection', true),
    globals: scope('global', true),
    variables: Object.assign(scope('local', false), {
      get: function (key) { return lookup(key); },
      has: function (key) { return lookup(key) !== undefined; },
    }),
    request: request,
    response: response,
    test: test,
    expect: expect,
    sendRequest: function () {
      throw new Error('pm.sendRequest is not supported in Localman scripts');
    },
  };

  globalThis.pm = pm;
  globalThis.test = test;
  globalThis.expect = expect;
  if (res) {
    globalThis.response = {
      status: res.code,
      statusText: res.statusText,
      headers: Object.assign({}, headerObj),
      time: res.time,
      size: res.size,
      json: json,
      text: function () { return res.body; },
    };
  }
  globalThis.require = function (name) {
    throw new Error("require('" + name + "') is not available in Localman scripts");
  };
  globalThis.postman = {
    setEnvironmentVariable: function (k, v) { pm.environment.set(k, v); },
    getEnvironmentVariable: function (k) { return pm.environment.get(k); },
    setGlobalVariable: function (k, v) { pm.globals.set(k, v); },
    getGlobalVariable: function (k) { return pm.globals.get(k); },
  };
  delete globalThis.__input;
})();
