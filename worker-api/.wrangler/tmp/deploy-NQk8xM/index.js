var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// node_modules/hono/dist/http-exception.js
var HTTPException = class extends Error {
  static {
    __name(this, "HTTPException");
  }
  res;
  status;
  /**
  * Creates an instance of `HTTPException`.
  * @param status - HTTP status code for the exception. Defaults to 500.
  * @param options - Additional options for the exception.
  */
  constructor(status = 500, options) {
    super(options?.message, { cause: options?.cause });
    this.res = options?.res;
    this.status = status;
  }
  /**
  * Returns the response object associated with the exception.
  * If a response object is not provided, a new response is created with the error message and status code.
  * @returns The response object.
  */
  getResponse() {
    if (this.res) return new Response(this.res.body, {
      status: this.status,
      headers: this.res.headers
    });
    return new Response(this.message, { status: this.status });
  }
};

// node_modules/hono/dist/request/constants.js
var GET_MATCH_RESULT = /* @__PURE__ */ Symbol();

// node_modules/hono/dist/utils/buffer.js
var bufferToFormData = /* @__PURE__ */ __name((arrayBuffer, contentType) => {
  return new Response(arrayBuffer, { headers: { "Content-Type": contentType.replace(/^[^;]+/, (mediaType) => mediaType.toLowerCase()) } }).formData();
}, "bufferToFormData");

// node_modules/hono/dist/utils/body.js
var MAX_NESTED_OBJECTS = 1e4;
var isRawRequest = /* @__PURE__ */ __name((request) => "headers" in request, "isRawRequest");
var parseBody = /* @__PURE__ */ __name(async (request, options = /* @__PURE__ */ Object.create(null)) => {
  const { all = false, dot = false } = options;
  const mediaType = (isRawRequest(request) ? request.headers : request.raw.headers).get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (mediaType === "multipart/form-data" || mediaType === "application/x-www-form-urlencoded") return parseFormData(request, {
    all,
    dot
  });
  return {};
}, "parseBody");
async function parseFormData(request, options) {
  if (!isRawRequest(request) && request.bodyCache.formData) return convertFormDataToBodyData(await request.bodyCache.formData, options);
  const headers = isRawRequest(request) ? request.headers : request.raw.headers;
  const arrayBuffer = await request.arrayBuffer();
  const formDataPromise = bufferToFormData(arrayBuffer, headers.get("Content-Type") || "");
  if (!isRawRequest(request)) request.bodyCache.formData = formDataPromise;
  const formData = await formDataPromise;
  if (formData) return convertFormDataToBodyData(formData, options);
  return {};
}
__name(parseFormData, "parseFormData");
function convertFormDataToBodyData(formData, options) {
  const form = /* @__PURE__ */ Object.create(null);
  const nestingState = { count: 0 };
  formData.forEach((value, key) => {
    if (!(options.all || key.endsWith("[]"))) form[key] = value;
    else handleParsingAllValues(form, key, value);
  });
  if (options.dot) Object.entries(form).forEach(([key, value]) => {
    if (key.includes(".")) {
      handleParsingNestedValues(form, key, value, nestingState);
      delete form[key];
    }
  });
  return form;
}
__name(convertFormDataToBodyData, "convertFormDataToBodyData");
var handleParsingAllValues = /* @__PURE__ */ __name((form, key, value) => {
  if (form[key] !== void 0) {
    if (Array.isArray(form[key])) form[key].push(value);
    else form[key] = [form[key], value];
  } else if (!key.endsWith("[]")) form[key] = value;
  else form[key] = [value];
}, "handleParsingAllValues");
var handleParsingNestedValues = /* @__PURE__ */ __name((form, key, value, state) => {
  if (/(?:^|\.)(?:__proto__|constructor\.prototype)\./.test(key)) return;
  let nestedForm = form;
  const keys = key.split(".", 34);
  if (keys.length > 33) throwNestingLimitExceeded();
  keys.forEach((key2, index) => {
    if (index === keys.length - 1) nestedForm[key2] = value;
    else {
      if (!nestedForm[key2] || typeof nestedForm[key2] !== "object" || Array.isArray(nestedForm[key2]) || nestedForm[key2] instanceof File) {
        if (state.count++ >= MAX_NESTED_OBJECTS) throwNestingLimitExceeded();
        nestedForm[key2] = /* @__PURE__ */ Object.create(null);
      }
      nestedForm = nestedForm[key2];
    }
  });
}, "handleParsingNestedValues");
var throwNestingLimitExceeded = /* @__PURE__ */ __name(() => {
  throw new Error("Nesting limit exceeded");
}, "throwNestingLimitExceeded");

// node_modules/hono/dist/utils/url.js
var splitPath = /* @__PURE__ */ __name((path) => {
  const paths = path.split("/");
  if (paths[0] === "") paths.shift();
  return paths;
}, "splitPath");
var splitRoutingPath = /* @__PURE__ */ __name((routePath2) => {
  const { groups, path } = extractGroupsFromPath(routePath2);
  const paths = splitPath(path);
  return replaceGroupMarks(paths, groups);
}, "splitRoutingPath");
var extractGroupsFromPath = /* @__PURE__ */ __name((path) => {
  const groups = [];
  path = path.replace(/\{[^}]+\}/g, (match2, index) => {
    const mark = `@${index}`;
    groups.push([mark, match2]);
    return mark;
  });
  return {
    groups,
    path
  };
}, "extractGroupsFromPath");
var replaceGroupMarks = /* @__PURE__ */ __name((paths, groups) => {
  for (let i = groups.length - 1; i >= 0; i--) {
    const [mark] = groups[i];
    for (let j = paths.length - 1; j >= 0; j--) if (paths[j].includes(mark)) {
      paths[j] = paths[j].replace(mark, groups[i][1]);
      break;
    }
  }
  return paths;
}, "replaceGroupMarks");
var patternCache = {};
var getPattern = /* @__PURE__ */ __name((label, next) => {
  if (label === "*") return "*";
  const match2 = label.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
  if (match2) {
    const cacheKey = `${label}#${next}`;
    if (!patternCache[cacheKey]) {
      if (match2[2]) patternCache[cacheKey] = next === "" ? [
        cacheKey,
        match2[1],
        new RegExp(`^(?:${match2[2]})(?=/$)`)
      ] : next && next[0] !== ":" && next[0] !== "*" ? [
        cacheKey,
        match2[1],
        new RegExp(`^(?:${match2[2]})(?=/${next})`)
      ] : [
        label,
        match2[1],
        new RegExp(`^(?:${match2[2]})$`)
      ];
      else patternCache[cacheKey] = [
        label,
        match2[1],
        true
      ];
    }
    return patternCache[cacheKey];
  }
  return null;
}, "getPattern");
var tryDecode = /* @__PURE__ */ __name((str, decoder2) => {
  try {
    return decoder2(str);
  } catch {
    return str.replace(/(?:%[0-9A-Fa-f]{2})+/g, (match2) => {
      try {
        return decoder2(match2);
      } catch {
        return match2;
      }
    });
  }
}, "tryDecode");
var decodeURIWithPreservedPercent = /* @__PURE__ */ __name((value) => decodeURI(value.includes("%25") ? value.replace(/%25/g, "%2525") : value), "decodeURIWithPreservedPercent");
var getPath = /* @__PURE__ */ __name((request) => {
  const url = request.url;
  const start = url.charCodeAt(0) === 47 ? 0 : url.indexOf("/", url.indexOf(":") + 4);
  let i = start;
  for (; i < url.length; i++) {
    const charCode = url.charCodeAt(i);
    if (charCode === 37) {
      const queryIndex = url.indexOf("?", i);
      const hashIndex = url.indexOf("#", i);
      const end = queryIndex === -1 ? hashIndex === -1 ? void 0 : hashIndex : hashIndex === -1 ? queryIndex : Math.min(queryIndex, hashIndex);
      const path = url.slice(start, end);
      const decoded = tryDecode(path, decodeURIWithPreservedPercent);
      if (/%(?![0-9A-Fa-f]{2})/.test(path)) {
        const rewritten = new URL("http://localhost");
        rewritten.pathname = decoded.replace(/[\\\t\n\r]/g, encodeURIComponent);
        if (tryDecode(rewritten.pathname, decodeURIWithPreservedPercent) !== decoded) return tryDecode(path.replace(/%(?![0-9A-Fa-f]{2})/g, "%25"), decodeURIWithPreservedPercent);
      }
      return decoded;
    } else if (charCode === 63 || charCode === 35) break;
  }
  return url.slice(start, i);
}, "getPath");
var getPathNoStrict = /* @__PURE__ */ __name((request) => {
  const result = getPath(request);
  return result.length > 1 && result.at(-1) === "/" ? result.slice(0, -1) : result;
}, "getPathNoStrict");
var mergePath = /* @__PURE__ */ __name((base, sub, ...rest) => {
  if (rest.length) sub = mergePath(sub, ...rest);
  return `${base?.[0] === "/" ? "" : "/"}${base}${sub === "/" ? "" : `${base?.at(-1) === "/" ? "" : "/"}${sub?.[0] === "/" ? sub.slice(1) : sub}`}`;
}, "mergePath");
var checkOptionalParameter = /* @__PURE__ */ __name((path) => {
  if (path.charCodeAt(path.length - 1) !== 63 || !path.includes(":")) return null;
  const segments = path.split("/");
  const results = [];
  let basePath = "";
  segments.forEach((segment) => {
    if (segment !== "" && !/\:/.test(segment)) basePath += "/" + segment;
    else if (/\:/.test(segment)) {
      if (segment.charCodeAt(segment.length - 1) === 63) {
        if (results.length === 0 && basePath === "") results.push("/");
        else results.push(basePath);
        const optionalSegment = segment.slice(0, -1);
        basePath += "/" + optionalSegment;
        results.push(basePath);
      } else basePath += "/" + segment;
    }
  });
  return results.filter((v, i, a) => a.indexOf(v) === i);
}, "checkOptionalParameter");
var tryDecodeURIComponent = /* @__PURE__ */ __name((str) => str.indexOf("%") !== -1 ? tryDecode(str, decodeURIComponent_) : str, "tryDecodeURIComponent");
var _decodeURI = /* @__PURE__ */ __name((value) => {
  if (value.indexOf("+") !== -1) value = value.replace(/\+/g, " ");
  return tryDecodeURIComponent(value);
}, "_decodeURI");
var _getQueryParam = /* @__PURE__ */ __name((url, key, multiple) => {
  const hashIndex = url.indexOf("#", 8);
  if (hashIndex !== -1) url = url.slice(0, hashIndex);
  let encoded;
  if (!multiple && key && !/[%+&=]/.test(key)) {
    const queryIndex = url.indexOf("?", 8);
    let keyIndex2 = queryIndex;
    if (keyIndex2 === -1) return;
    if (!url.startsWith(key, keyIndex2 + 1)) keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    while (keyIndex2 !== -1) {
      const trailingKeyCode = url.charCodeAt(keyIndex2 + key.length + 1);
      if (trailingKeyCode === 61 || trailingKeyCode === 38 || isNaN(trailingKeyCode)) {
        if (keyIndex2 > queryIndex && /(?:^|&)[^=&]*[%+]/.test(url.slice(queryIndex + 1, keyIndex2))) break;
        if (trailingKeyCode === 61) {
          const valueIndex = keyIndex2 + key.length + 2;
          const endIndex = url.indexOf("&", valueIndex);
          return _decodeURI(url.slice(valueIndex, endIndex === -1 ? void 0 : endIndex));
        }
        return "";
      }
      keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    }
    encoded = /[%+]/.test(url);
    if (!encoded) return;
  }
  const results = /* @__PURE__ */ Object.create(null);
  encoded ??= /[%+]/.test(url);
  let keyIndex = url.indexOf("?", 8);
  while (keyIndex !== -1) {
    const nextKeyIndex = url.indexOf("&", keyIndex + 1);
    let valueIndex = url.indexOf("=", keyIndex);
    if (valueIndex > nextKeyIndex && nextKeyIndex !== -1) valueIndex = -1;
    let name = url.slice(keyIndex + 1, valueIndex === -1 ? nextKeyIndex === -1 ? void 0 : nextKeyIndex : valueIndex);
    if (encoded) name = _decodeURI(name);
    keyIndex = nextKeyIndex;
    if (name === "") continue;
    let value;
    if (valueIndex === -1) value = "";
    else {
      value = url.slice(valueIndex + 1, nextKeyIndex === -1 ? void 0 : nextKeyIndex);
      if (encoded) value = _decodeURI(value);
    }
    if (multiple) {
      if (!(results[name] && Array.isArray(results[name]))) results[name] = [];
      results[name].push(value);
    } else results[name] ??= value;
  }
  return key ? results[key] : results;
}, "_getQueryParam");
var getQueryParam = _getQueryParam;
var getQueryParams = /* @__PURE__ */ __name((url, key) => {
  return _getQueryParam(url, key, true);
}, "getQueryParams");
var decodeURIComponent_ = decodeURIComponent;

// node_modules/hono/dist/request.js
var HonoRequest = class {
  static {
    __name(this, "HonoRequest");
  }
  /**
  * `.raw` can get the raw Request object.
  *
  * @see {@link https://hono.dev/docs/api/request#raw}
  *
  * @example
  * ```ts
  * // For Cloudflare Workers
  * app.post('/', async (c) => {
  *   const metadata = c.req.raw.cf?.hostMetadata?
  *   ...
  * })
  * ```
  */
  raw;
  #validatedData;
  #matchResult;
  routeIndex = 0;
  /**
  * `.path` can get the pathname of the request.
  *
  * @see {@link https://hono.dev/docs/api/request#path}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const pathname = c.req.path // `/about/me`
  * })
  * ```
  */
  path;
  bodyCache = {};
  constructor(request, path = "/", matchResult = [[]]) {
    this.raw = request;
    this.path = path;
    this.#matchResult = matchResult;
  }
  param(key) {
    return key ? this.#getDecodedParam(key) : this.#getAllDecodedParams();
  }
  #getDecodedParam(key) {
    const paramKey = this.#matchResult[0][this.routeIndex]?.[1][key];
    const param = this.#getParamValue(paramKey);
    return param && tryDecodeURIComponent(param);
  }
  #getAllDecodedParams() {
    const decoded = {};
    const keys = Object.keys(this.#matchResult[0][this.routeIndex]?.[1] ?? {});
    for (const key of keys) {
      const value = this.#getParamValue(this.#matchResult[0][this.routeIndex][1][key]);
      if (value !== void 0) decoded[key] = tryDecodeURIComponent(value);
    }
    return decoded;
  }
  #getParamValue(paramKey) {
    return this.#matchResult[1] ? this.#matchResult[1][paramKey] : paramKey;
  }
  query(key) {
    return getQueryParam(this.url, key);
  }
  queries(key) {
    return getQueryParams(this.url, key);
  }
  header(name) {
    if (name) return this.raw.headers.get(name) ?? void 0;
    const headerData = /* @__PURE__ */ Object.create(null);
    this.raw.headers.forEach((value, key) => {
      headerData[key] = value;
    });
    return headerData;
  }
  async parseBody(options) {
    return parseBody(this, options);
  }
  #cachedBody = /* @__PURE__ */ __name((key) => {
    const { bodyCache, raw: raw2 } = this;
    const cachedBody = bodyCache[key];
    if (cachedBody) return cachedBody;
    for (const anyCachedKey in bodyCache) return bodyCache[anyCachedKey].then((body) => {
      if (anyCachedKey === "json") body = JSON.stringify(body);
      const contentType = anyCachedKey === "formData" ? void 0 : raw2.headers.get("content-type");
      return new Response(body, { headers: contentType ? { "Content-Type": contentType } : void 0 })[key]();
    });
    return bodyCache[key] = raw2[key]();
  }, "#cachedBody");
  /**
  * `.json()` can parse Request body of type `application/json`
  *
  * @see {@link https://hono.dev/docs/api/request#json}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.json()
  * })
  * ```
  */
  json() {
    return this.#cachedBody("text").then((text) => JSON.parse(text));
  }
  /**
  * `.text()` can parse Request body of type `text/plain`
  *
  * @see {@link https://hono.dev/docs/api/request#text}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.text()
  * })
  * ```
  */
  text() {
    return this.#cachedBody("text");
  }
  /**
  * `.arrayBuffer()` parse Request body as an `ArrayBuffer`
  *
  * @see {@link https://hono.dev/docs/api/request#arraybuffer}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.arrayBuffer()
  * })
  * ```
  */
  arrayBuffer() {
    return this.#cachedBody("arrayBuffer");
  }
  /**
  * `.bytes()` parses the request body as a `Uint8Array`.
  *
  * @see {@link https://hono.dev/docs/api/request#bytes}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.bytes()
  * })
  * ```
  */
  bytes() {
    return this.#cachedBody("arrayBuffer").then((buffer2) => new Uint8Array(buffer2));
  }
  /**
  * Parses the request body as a `Blob`.
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.blob();
  * });
  * ```
  * @see https://hono.dev/docs/api/request#blob
  */
  blob() {
    return this.#cachedBody("blob");
  }
  /**
  * Parses the request body as `FormData`.
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.formData();
  * });
  * ```
  * @see https://hono.dev/docs/api/request#formdata
  */
  formData() {
    return this.#cachedBody("formData");
  }
  /**
  * Adds validated data to the request.
  *
  * @param target - The target of the validation.
  * @param data - The validated data to add.
  */
  addValidatedData(target, data) {
    (this.#validatedData ??= {})[target] = data;
  }
  valid(target) {
    return this.#validatedData?.[target];
  }
  /**
  * `.url` can get the request url strings.
  *
  * @see {@link https://hono.dev/docs/api/request#url}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const url = c.req.url // `http://localhost:8787/about/me`
  *   ...
  * })
  * ```
  */
  get url() {
    return this.raw.url;
  }
  /**
  * `.method` can get the method name of the request.
  *
  * @see {@link https://hono.dev/docs/api/request#method}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const method = c.req.method // `GET`
  * })
  * ```
  */
  get method() {
    return this.raw.method;
  }
  get [GET_MATCH_RESULT]() {
    return this.#matchResult;
  }
  /**
  * `.matchedRoutes` can return a matched route in the handler
  *
  * @deprecated
  *
  * Use matchedRoutes helper defined in "hono/route" instead.
  *
  * @see {@link https://hono.dev/docs/api/request#matchedroutes}
  *
  * @example
  * ```ts
  * app.use('*', async function logger(c, next) {
  *   await next()
  *   c.req.matchedRoutes.forEach(({ handler, method, path }, i) => {
  *     const name = handler.name || (handler.length < 2 ? '[handler]' : '[middleware]')
  *     console.log(
  *       method,
  *       ' ',
  *       path,
  *       ' '.repeat(Math.max(10 - path.length, 0)),
  *       name,
  *       i === c.req.routeIndex ? '<- respond from here' : ''
  *     )
  *   })
  * })
  * ```
  */
  get matchedRoutes() {
    return this.#matchResult[0].map(([[, route]]) => route);
  }
  /**
  * `.routePath` can retrieve the path registered within the handler
  *
  * @deprecated
  *
  * Use routePath helper defined in "hono/route" instead.
  *
  * @see {@link https://hono.dev/docs/api/request#routepath}
  *
  * @example
  * ```ts
  * app.get('/posts/:id', (c) => {
  *   return c.json({ path: c.req.routePath })
  * })
  * ```
  */
  get routePath() {
    return this.#matchResult[0].map(([[, route]]) => route)[this.routeIndex].path;
  }
};

// node_modules/hono/dist/utils/html.js
var HtmlEscapedCallbackPhase = {
  Stringify: 1,
  BeforeStream: 2,
  Stream: 3
};
var raw = /* @__PURE__ */ __name((value, callbacks) => {
  const escapedString = new String(value);
  escapedString.isEscaped = true;
  escapedString.callbacks = callbacks;
  return escapedString;
}, "raw");
var resolveCallback = /* @__PURE__ */ __name(async (str, phase, preserveCallbacks, context, buffer2) => {
  if (typeof str === "object" && !(str instanceof String)) {
    if (!(str instanceof Promise)) str = str.toString();
    if (str instanceof Promise) str = await str;
  }
  const callbacks = str.callbacks;
  if (!callbacks?.length) return Promise.resolve(str);
  if (buffer2) buffer2[0] += str;
  else buffer2 = [str];
  const resStr = Promise.all(callbacks.map((c) => c({
    phase,
    buffer: buffer2,
    context
  }))).then((res) => Promise.all(res.filter(Boolean).map((str2) => resolveCallback(str2, phase, false, context, buffer2))).then(() => buffer2[0]));
  if (preserveCallbacks) return raw(await resStr, callbacks);
  else return resStr;
}, "resolveCallback");

// node_modules/hono/dist/context.js
var TEXT_PLAIN = "text/plain; charset=UTF-8";
var setDefaultContentType = /* @__PURE__ */ __name((contentType, headers) => {
  return {
    "Content-Type": contentType,
    ...headers
  };
}, "setDefaultContentType");
var createResponseInstance = /* @__PURE__ */ __name((body, init) => new Response(body, init), "createResponseInstance");
var Context = class {
  static {
    __name(this, "Context");
  }
  #rawRequest;
  #req;
  /**
  * `.env` can get bindings (environment variables, secrets, KV namespaces, D1 database, R2 bucket etc.) in Cloudflare Workers.
  *
  * @see {@link https://hono.dev/docs/api/context#env}
  *
  * @example
  * ```ts
  * // Environment object for Cloudflare Workers
  * app.get('*', async c => {
  *   const counter = c.env.COUNTER
  * })
  * ```
  */
  env = {};
  #var;
  finalized = false;
  /**
  * `.error` can get the error object from the middleware if the Handler throws an error.
  *
  * @see {@link https://hono.dev/docs/api/context#error}
  *
  * @example
  * ```ts
  * app.use('*', async (c, next) => {
  *   await next()
  *   if (c.error) {
  *     // do something...
  *   }
  * })
  * ```
  */
  error;
  #status;
  #executionCtx;
  #res;
  #layout;
  #renderer;
  #notFoundHandler;
  #preparedHeaders;
  #matchResult;
  #path;
  /**
  * Creates an instance of the Context class.
  *
  * @param req - The Request object.
  * @param options - Optional configuration options for the context.
  */
  constructor(req, options) {
    this.#rawRequest = req;
    if (options) {
      this.#executionCtx = options.executionCtx;
      this.env = options.env;
      this.#notFoundHandler = options.notFoundHandler;
      this.#path = options.path;
      this.#matchResult = options.matchResult;
    }
  }
  /**
  * `.req` is the instance of {@link HonoRequest}.
  */
  get req() {
    this.#req ??= new HonoRequest(this.#rawRequest, this.#path, this.#matchResult);
    return this.#req;
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#event}
  * The FetchEvent associated with the current request.
  *
  * @throws Will throw an error if the context does not have a FetchEvent.
  */
  get event() {
    if (this.#executionCtx && "respondWith" in this.#executionCtx) return this.#executionCtx;
    else throw Error("This context has no FetchEvent");
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#executionctx}
  * The ExecutionContext associated with the current request.
  *
  * @throws Will throw an error if the context does not have an ExecutionContext.
  */
  get executionCtx() {
    if (this.#executionCtx) return this.#executionCtx;
    else throw Error("This context has no ExecutionContext");
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#res}
  * The Response object for the current request.
  */
  get res() {
    return this.#res ||= createResponseInstance(null, { headers: this.#preparedHeaders ??= new Headers() });
  }
  /**
  * Sets the Response object for the current request.
  *
  * @param _res - The Response object to set.
  */
  set res(_res) {
    if (this.#res && _res) {
      _res = createResponseInstance(_res.body, _res);
      for (const [k, v] of this.#res.headers.entries()) {
        if (k === "content-type") continue;
        if (k === "set-cookie") {
          const cookies = this.#res.headers.getSetCookie();
          _res.headers.delete("set-cookie");
          for (const cookie of cookies) _res.headers.append("set-cookie", cookie);
        } else _res.headers.set(k, v);
      }
    }
    this.#res = _res;
    this.finalized = true;
  }
  /**
  * `.render()` can create a response within a layout.
  *
  * @see {@link https://hono.dev/docs/api/context#render-setrenderer}
  *
  * @example
  * ```ts
  * app.get('/', (c) => {
  *   return c.render('Hello!')
  * })
  * ```
  */
  render = /* @__PURE__ */ __name((...args) => {
    this.#renderer ??= (content) => this.html(content);
    return this.#renderer(...args);
  }, "render");
  /**
  * Sets the layout for the response.
  *
  * @param layout - The layout to set.
  * @returns The layout function.
  */
  setLayout = /* @__PURE__ */ __name((layout) => this.#layout = layout, "setLayout");
  /**
  * Gets the current layout for the response.
  *
  * @returns The current layout function.
  */
  getLayout = /* @__PURE__ */ __name(() => this.#layout, "getLayout");
  /**
  * `.setRenderer()` can set the layout in the custom middleware.
  *
  * @see {@link https://hono.dev/docs/api/context#render-setrenderer}
  *
  * @example
  * ```tsx
  * app.use('*', async (c, next) => {
  *   c.setRenderer((content) => {
  *     return c.html(
  *       <html>
  *         <body>
  *           <p>{content}</p>
  *         </body>
  *       </html>
  *     )
  *   })
  *   await next()
  * })
  * ```
  */
  setRenderer = /* @__PURE__ */ __name((renderer) => {
    this.#renderer = renderer;
  }, "setRenderer");
  /**
  * `.header()` can set headers.
  *
  * @see {@link https://hono.dev/docs/api/context#header}
  *
  * @example
  * ```ts
  * app.get('/welcome', (c) => {
  *   // Set headers
  *   c.header('X-Message', 'Hello!')
  *   c.header('Content-Type', 'text/plain')
  *
  *   // Append multiple headers using the append option (e.g. Vary)
  *   c.header('Vary', 'Accept-Encoding', { append: true })
  *   c.header('Vary', 'User-Agent', { append: true })
  *
  *   return c.body('Thank you for coming')
  * })
  * ```
  */
  header = /* @__PURE__ */ __name((name, value, options) => {
    if (this.finalized && !this.#res.bodyUsed) this.#res = createResponseInstance(this.#res.body, this.#res);
    const headers = this.#res ? this.#res.headers : this.#preparedHeaders ??= new Headers();
    if (value === void 0) headers.delete(name);
    else if (options?.append) headers.append(name, value);
    else headers.set(name, value);
  }, "header");
  status = /* @__PURE__ */ __name((status) => {
    this.#status = status;
  }, "status");
  /**
  * `.set()` can set the value specified by the key.
  *
  * @see {@link https://hono.dev/docs/api/context#set-get}
  *
  * @example
  * ```ts
  * app.use('*', async (c, next) => {
  *   c.set('message', 'Hono is hot!!')
  *   await next()
  * })
  * ```
  */
  set = /* @__PURE__ */ __name((key, value) => {
    this.#var ??= /* @__PURE__ */ new Map();
    this.#var.set(key, value);
  }, "set");
  /**
  * `.get()` can use the value specified by the key.
  *
  * @see {@link https://hono.dev/docs/api/context#set-get}
  *
  * @example
  * ```ts
  * app.get('/', (c) => {
  *   const message = c.get('message')
  *   return c.text(`The message is "${message}"`)
  * })
  * ```
  */
  get = /* @__PURE__ */ __name((key) => {
    return this.#var ? this.#var.get(key) : void 0;
  }, "get");
  /**
  * `.var` can access the value of a variable.
  *
  * @see {@link https://hono.dev/docs/api/context#var}
  *
  * @example
  * ```ts
  * const result = c.var.client.oneMethod()
  * ```
  */
  get var() {
    if (!this.#var) return {};
    return Object.fromEntries(this.#var);
  }
  #newResponse(data, arg, headers) {
    let responseHeaders = this.#res ? new Headers(this.#res.headers) : this.#preparedHeaders;
    if (typeof arg === "object" && arg.headers) {
      responseHeaders ??= new Headers();
      for (const [key, value] of new Headers(arg.headers)) if (key === "set-cookie") responseHeaders.append(key, value);
      else responseHeaders.set(key, value);
    }
    if (headers) {
      if (!responseHeaders) {
        let count = 0;
        for (const k in headers) if (++count > 1 || typeof headers[k] !== "string") {
          responseHeaders = new Headers();
          break;
        }
      }
      if (responseHeaders) for (const k in headers) {
        const v = headers[k];
        if (typeof v === "string") responseHeaders.set(k, v);
        else {
          responseHeaders.delete(k);
          for (const v2 of v) responseHeaders.append(k, v2);
        }
      }
    }
    const status = typeof arg === "number" ? arg : arg?.status ?? this.#status;
    return createResponseInstance(data, {
      status,
      headers: responseHeaders ?? headers
    });
  }
  newResponse = /* @__PURE__ */ __name((...args) => this.#newResponse(...args), "newResponse");
  /**
  * `.body()` can return the HTTP response.
  * You can set headers with `.header()` and set HTTP status code with `.status`.
  * This can also be set in `.text()`, `.json()` and so on.
  *
  * @see {@link https://hono.dev/docs/api/context#body}
  *
  * @example
  * ```ts
  * app.get('/welcome', (c) => {
  *   // Set headers
  *   c.header('X-Message', 'Hello!')
  *   c.header('Content-Type', 'text/plain')
  *   // Set HTTP status code
  *   c.status(201)
  *
  *   // Return the response body
  *   return c.body('Thank you for coming')
  * })
  * ```
  */
  body = /* @__PURE__ */ __name((data, arg, headers) => this.#newResponse(data, arg, headers), "body");
  /**
  * `.text()` can render text as `Content-Type:text/plain`.
  *
  * @see {@link https://hono.dev/docs/api/context#text}
  *
  * @example
  * ```ts
  * app.get('/say', (c) => {
  *   return c.text('Hello!')
  * })
  * ```
  */
  text = /* @__PURE__ */ __name((text, arg, headers) => {
    return !this.#preparedHeaders && !this.#status && !arg && !headers && !this.finalized ? new Response(text) : this.#newResponse(text, arg, setDefaultContentType(TEXT_PLAIN, headers));
  }, "text");
  /**
  * `.json()` can render JSON as `Content-Type:application/json`.
  *
  * @see {@link https://hono.dev/docs/api/context#json}
  *
  * @example
  * ```ts
  * app.get('/api', (c) => {
  *   return c.json({ message: 'Hello!' })
  * })
  * ```
  */
  json = /* @__PURE__ */ __name((object, arg, headers) => {
    return this.#newResponse(JSON.stringify(object), arg, setDefaultContentType("application/json", headers));
  }, "json");
  html = /* @__PURE__ */ __name((html, arg, headers) => {
    const res = /* @__PURE__ */ __name((html2) => this.#newResponse(html2, arg, setDefaultContentType("text/html; charset=UTF-8", headers)), "res");
    return typeof html === "object" ? resolveCallback(html, HtmlEscapedCallbackPhase.Stringify, false, {}).then(res) : res(html);
  }, "html");
  /**
  * `.redirect()` can Redirect, default status code is 302.
  *
  * @see {@link https://hono.dev/docs/api/context#redirect}
  *
  * @example
  * ```ts
  * app.get('/redirect', (c) => {
  *   return c.redirect('/')
  * })
  * app.get('/redirect-permanently', (c) => {
  *   return c.redirect('/', 301)
  * })
  * ```
  */
  redirect = /* @__PURE__ */ __name((location, status) => {
    const locationString = String(location);
    this.header("Location", !/[^\x00-\xFF]/.test(locationString) ? locationString : encodeURI(locationString));
    return this.newResponse(null, status ?? 302);
  }, "redirect");
  /**
  * `.notFound()` can return the Not Found Response.
  *
  * @see {@link https://hono.dev/docs/api/context#notfound}
  *
  * @example
  * ```ts
  * app.get('/notfound', (c) => {
  *   return c.notFound()
  * })
  * ```
  */
  notFound = /* @__PURE__ */ __name(() => {
    this.#notFoundHandler ??= () => createResponseInstance();
    return this.#notFoundHandler(this);
  }, "notFound");
};

// node_modules/hono/dist/compose.js
var compose = /* @__PURE__ */ __name((middleware, onError, onNotFound) => {
  return (context, next) => {
    let index = -1;
    return dispatch(0);
    async function dispatch(i) {
      if (i <= index) throw new Error("next() called multiple times");
      index = i;
      let res;
      let isError = false;
      let handler;
      if (middleware[i]) {
        handler = middleware[i][0][0];
        context.req.routeIndex = i;
      } else handler = i === middleware.length && next || void 0;
      if (handler) try {
        res = await handler(context, () => dispatch(i + 1));
      } catch (err) {
        if (err instanceof Error && onError) {
          context.error = err;
          res = await onError(err, context);
          isError = true;
        } else throw err;
      }
      else if (context.finalized === false && onNotFound) res = await onNotFound(context);
      if (res && (context.finalized === false || isError)) context.res = res;
      return context;
    }
    __name(dispatch, "dispatch");
  };
}, "compose");

// node_modules/hono/dist/helper/route/index.js
var matchedRoutes = /* @__PURE__ */ __name((c) => c.req[GET_MATCH_RESULT][0].map(([[, route]]) => route), "matchedRoutes");
var routePath = /* @__PURE__ */ __name((c, index) => matchedRoutes(c).at(index ?? c.req.routeIndex)?.path ?? "", "routePath");

// node_modules/hono/dist/router.js
var METHODS = [
  "get",
  "post",
  "put",
  "delete",
  "options",
  "patch",
  "query"
];
var MESSAGE_MATCHER_IS_ALREADY_BUILT = "Can not add a route since the matcher is already built.";
var UnsupportedPathError = class extends Error {
  static {
    __name(this, "UnsupportedPathError");
  }
};

// node_modules/hono/dist/utils/constants.js
var COMPOSED_HANDLER = "__COMPOSED_HANDLER";

// node_modules/hono/dist/utils/mount.js
var countTrailingSlashes = /* @__PURE__ */ __name((path) => {
  let index = path.length;
  while (index > 0 && path.charCodeAt(index - 1) === 47) index--;
  return path.length - index;
}, "countTrailingSlashes");
var getPathPrefixLength = /* @__PURE__ */ __name((c, pathPrefix, routePath2) => {
  if (!/[:*]/.test(pathPrefix)) return pathPrefix.length;
  const path = c.req.path;
  const matchResult = c.req[GET_MATCH_RESULT];
  const paramNames = /* @__PURE__ */ new Set();
  let length = 0;
  for (const part of splitRoutingPath(pathPrefix)) {
    if (part[0] === ":" && part.endsWith("}?")) throw new Error(`mount(): Optional regular expression parameters are not supported in "${routePath2}".`);
    const pattern = getPattern(part);
    if (pattern && pattern !== "*") {
      const name = pattern[1];
      if (paramNames.has(name)) throw new Error(`mount(): Duplicate path parameter "${name}" in "${routePath2}".`);
      paramNames.add(name);
    }
    if (pattern && pattern !== "*" && pattern[2] !== true) {
      const value = matchResult.length === 2 ? matchResult[1][matchResult[0][c.req.routeIndex][1][pattern[1]]] : matchResult[0][c.req.routeIndex][1][pattern[1]];
      length += value.length + 1;
    } else if (pattern || part.endsWith("*")) {
      const end = path.indexOf("/", length + 1);
      length = end === -1 ? path.length : end;
    } else length += part.length + 1;
  }
  return length;
}, "getPathPrefixLength");
var createMountedRequest = /* @__PURE__ */ __name((c, pathPrefix, routePath2) => {
  if (/[^/]\*$/.test(routePath2)) throw new Error(`mount(): Wildcard must follow "/" in "${routePath2}".`);
  const prefixLength = getPathPrefixLength(c, pathPrefix, routePath2);
  const path = c.req.path.slice(prefixLength) || "/";
  if (prefixLength > c.req.path.length || path[0] !== "/" || /\/(?:\.|%2e){1,2}(?:\/|$)/i.test(path)) throw new HTTPException(400, { message: "Invalid mounted path" });
  const rawUrl = c.req.raw.url;
  if (/^[^/?#]*\/\/[^/?#\\]*[?#\\]/.test(rawUrl)) throw new HTTPException(400, { message: "Invalid mounted path" });
  const rawPathEnd = rawUrl.search(/[?#]/);
  const rawTrailingSlashes = countTrailingSlashes(rawPathEnd === -1 ? rawUrl : rawUrl.slice(0, rawPathEnd));
  if (rawTrailingSlashes > 1 && countTrailingSlashes(c.req.path) === rawTrailingSlashes - 1) throw new HTTPException(400, { message: "Invalid mounted path" });
  const url = new URL(rawUrl);
  url.pathname = path.replace(/[\\\t\n\r]/g, encodeURIComponent);
  if (path.includes("%")) {
    let decoded;
    try {
      decoded = decodeURI(path);
    } catch {
    }
    if (decoded === void 0) {
      if (tryDecode(url.pathname, (value) => decodeURI(value.replace(/%25/g, "%2525"))) !== path) throw new HTTPException(400, { message: "Invalid mounted path" });
    }
  }
  return new Request(url, c.req.raw);
}, "createMountedRequest");

// node_modules/hono/dist/hono-base.js
var notFoundHandler = /* @__PURE__ */ __name((c) => {
  return c.text("404 Not Found", 404);
}, "notFoundHandler");
var errorHandler = /* @__PURE__ */ __name((err, c) => {
  if ("getResponse" in err) {
    const res = err.getResponse();
    return c.newResponse(res.body, res);
  }
  console.error(err);
  return c.text("Internal Server Error", 500);
}, "errorHandler");
var Hono = class Hono2 {
  static {
    __name(this, "Hono");
  }
  get;
  post;
  put;
  delete;
  options;
  patch;
  query;
  all;
  on;
  use;
  router;
  getPath;
  _basePath = "/";
  #path = "/";
  routes = [];
  constructor(options = {}) {
    [...METHODS, "all"].forEach((method) => {
      this[method] = (args1, ...args) => {
        const methodName = method.toUpperCase();
        if (typeof args1 === "string") this.#path = args1;
        else this.#addRoute(methodName, this.#path, args1);
        args.forEach((handler) => {
          this.#addRoute(methodName, this.#path, handler);
        });
        return this;
      };
    });
    this.on = (method, path, ...handlers) => {
      for (const p of [path].flat()) {
        this.#path = p;
        for (const m of [method].flat()) {
          const methodName = m.toUpperCase();
          for (const handler of handlers) this.#addRoute(methodName, this.#path, handler);
        }
      }
      return this;
    };
    this.use = (arg1, ...handlers) => {
      if (typeof arg1 === "string") this.#path = arg1;
      else {
        this.#path = "*";
        handlers.unshift(arg1);
      }
      handlers.forEach((handler) => {
        this.#addRoute("ALL", this.#path, handler);
      });
      return this;
    };
    const { strict, ...optionsWithoutStrict } = options;
    Object.assign(this, optionsWithoutStrict);
    this.getPath = strict ?? true ? options.getPath ?? getPath : getPathNoStrict;
  }
  #clone() {
    const clone = new Hono2({
      router: this.router,
      getPath: this.getPath
    });
    clone.errorHandler = this.errorHandler;
    clone.#notFoundHandler = this.#notFoundHandler;
    clone.routes = this.routes;
    return clone;
  }
  #notFoundHandler = notFoundHandler;
  errorHandler = errorHandler;
  /**
  * `.route()` allows grouping other Hono instance in routes.
  *
  * @see {@link https://hono.dev/docs/api/routing#grouping}
  *
  * @param {string} path - base Path
  * @param {Hono} app - other Hono instance
  * @returns {Hono} routed Hono instance
  *
  * @example
  * ```ts
  * const app = new Hono()
  * const app2 = new Hono()
  *
  * app2.get("/user", (c) => c.text("user"))
  * app.route("/api", app2) // GET /api/user
  * ```
  */
  route(path, app2) {
    const subApp = this.basePath(path);
    app2.routes.map((r) => {
      let handler;
      if (app2.errorHandler === errorHandler) handler = r.handler;
      else {
        handler = /* @__PURE__ */ __name(async (c, next) => (await compose([], app2.errorHandler)(c, () => r.handler(c, next))).res, "handler");
        handler[COMPOSED_HANDLER] = r.handler;
      }
      subApp.#addRoute(r.method, r.path, handler, r.basePath);
    });
    return this;
  }
  /**
  * `.basePath()` allows base paths to be specified.
  *
  * @see {@link https://hono.dev/docs/api/routing#base-path}
  *
  * @param {string} path - base Path
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * const api = new Hono().basePath('/api')
  * ```
  */
  basePath(path) {
    const subApp = this.#clone();
    subApp._basePath = mergePath(this._basePath, path);
    return subApp;
  }
  /**
  * `.onError()` handles an error and returns a customized Response.
  *
  * @see {@link https://hono.dev/docs/api/hono#error-handling}
  *
  * @param {ErrorHandler} handler - request Handler for error
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * app.onError((err, c) => {
  *   console.error(`${err}`)
  *   return c.text('Custom Error Message', 500)
  * })
  * ```
  */
  onError = /* @__PURE__ */ __name((handler) => {
    this.errorHandler = handler;
    return this;
  }, "onError");
  /**
  * `.notFound()` allows you to customize a Not Found Response.
  *
  * @see {@link https://hono.dev/docs/api/hono#not-found}
  *
  * @param {NotFoundHandler} handler - request handler for not-found
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * app.notFound((c) => {
  *   return c.text('Custom 404 Message', 404)
  * })
  * ```
  */
  notFound = /* @__PURE__ */ __name((handler) => {
    this.#notFoundHandler = handler;
    return this;
  }, "notFound");
  /**
  * `.mount()` allows you to mount applications built with other frameworks into your Hono application.
  *
  * @deprecated Use `mount()` from `hono/mount` instead. `.mount()` will be removed in v5.
  *
  * @see {@link https://hono.dev/docs/api/hono#mount}
  *
  * @param {string} path - base Path
  * @param {Function} applicationHandler - other Request Handler
  * @param {MountOptions} [options] - options of `.mount()`
  * @returns {Hono} mounted Hono instance
  * @throws {Error} If automatic request rewriting encounters duplicate path parameter names or an optional regular expression parameter.
  * @throws {HTTPException} With status 400 if automatic request rewriting cannot safely preserve the routed path.
  *
  * @example
  * ```ts
  * import { Router as IttyRouter } from 'itty-router'
  * import { Hono } from 'hono'
  * // Create itty-router application
  * const ittyRouter = IttyRouter()
  * // GET /itty-router/hello
  * ittyRouter.get('/hello', () => new Response('Hello from itty-router'))
  *
  * const app = new Hono()
  * app.mount('/itty-router', ittyRouter.handle)
  * ```
  *
  * @example
  * ```ts
  * const app = new Hono()
  * // Send the request to another application without modification.
  * app.mount('/app', anotherApp, {
  *   replaceRequest: (req) => req,
  * })
  * ```
  */
  mount(path, applicationHandler, options) {
    let replaceRequest;
    let optionHandler;
    if (options) {
      if (typeof options === "function") optionHandler = options;
      else {
        optionHandler = options.optionHandler;
        if (options.replaceRequest === false) replaceRequest = /* @__PURE__ */ __name((request) => request, "replaceRequest");
        else replaceRequest = options.replaceRequest;
      }
    }
    const getOptions = optionHandler ? (c) => {
      const options2 = optionHandler(c);
      return Array.isArray(options2) ? options2 : [options2];
    } : (c) => {
      let executionContext = void 0;
      try {
        executionContext = c.executionCtx;
      } catch {
      }
      return [c.env, executionContext];
    };
    const defaultReplaceRequest = /* @__PURE__ */ __name((c) => {
      const mountedRoutePath = routePath(c);
      return createMountedRequest(c, mountedRoutePath.replace(/\/?\*$/, ""), mountedRoutePath);
    }, "defaultReplaceRequest");
    const handler = /* @__PURE__ */ __name(async (c, next) => {
      const res = await applicationHandler(replaceRequest ? replaceRequest(c.req.raw) : defaultReplaceRequest(c), ...getOptions(c));
      if (res) return res;
      await next();
    }, "handler");
    this.#addRoute("ALL", /(?:^|\/)\*$/.test(path) ? path : mergePath(path, "*"), handler);
    return this;
  }
  #addRoute(method, path, handler, baseRoutePath) {
    path = mergePath(this._basePath, path);
    const r = {
      basePath: baseRoutePath !== void 0 ? mergePath(this._basePath, baseRoutePath) : this._basePath,
      path,
      method,
      handler
    };
    this.router.add(method, path, [handler, r]);
    this.routes.push(r);
  }
  #handleError(err, c) {
    if (err instanceof Error) return this.errorHandler(err, c);
    throw err;
  }
  #dispatch(request, executionCtx, env, method) {
    if (method === "HEAD") return (async () => {
      const res = await this.#dispatch(request, executionCtx, env, "GET");
      const headRes = new Response(null, res);
      res.body?.cancel().catch(() => {
      });
      return headRes;
    })();
    const path = this.getPath(request, { env });
    const matchResult = this.router.match(method, path);
    const c = new Context(request, {
      path,
      matchResult,
      env,
      executionCtx,
      notFoundHandler: this.#notFoundHandler
    });
    if (matchResult[0].length === 1) {
      let res;
      try {
        res = matchResult[0][0][0][0](c, async () => {
          c.res = await this.#notFoundHandler(c);
        });
      } catch (err) {
        return this.#handleError(err, c);
      }
      return res instanceof Promise ? res.then((resolved) => resolved || (c.finalized ? c.res : this.#notFoundHandler(c))).catch((err) => this.#handleError(err, c)) : res ?? this.#notFoundHandler(c);
    }
    const composed = compose(matchResult[0], this.errorHandler, this.#notFoundHandler);
    return (async () => {
      try {
        const context = await composed(c);
        if (!context.finalized) throw new Error("Context is not finalized. Did you forget to return a Response object or `await next()`?");
        return context.res;
      } catch (err) {
        return this.#handleError(err, c);
      }
    })();
  }
  /**
  * `.fetch()` will be entry point of your app.
  *
  * @see {@link https://hono.dev/docs/api/hono#fetch}
  *
  * @param {Request} request - request Object of request
  * @param {Env} env - env Object
  * @param {ExecutionContext} executionCtx - context of execution
  * @returns {Response | Promise<Response>} response of request
  *
  */
  fetch = /* @__PURE__ */ __name((request, ...rest) => {
    return this.#dispatch(request, rest[1], rest[0], request.method);
  }, "fetch");
  /**
  * `.request()` is a useful method for testing.
  * You can pass a URL or pathname to send a GET request.
  * app will return a Response object.
  * ```ts
  * test('GET /hello is ok', async () => {
  *   const res = await app.request('/hello')
  *   expect(res.status).toBe(200)
  * })
  * ```
  * @see https://hono.dev/docs/api/hono#request
  */
  request = /* @__PURE__ */ __name((input, requestInit, Env, executionCtx) => {
    if (input instanceof Request) return this.fetch(requestInit ? new Request(input, requestInit) : input, Env, executionCtx);
    input = input.toString();
    return this.fetch(new Request(/^https?:\/\//.test(input) ? input : `http://localhost${mergePath("/", input)}`, requestInit), Env, executionCtx);
  }, "request");
  /**
  * `.fire()` automatically adds a global fetch event listener.
  * This can be useful for environments that adhere to the Service Worker API, such as non-ES module Cloudflare Workers.
  * @deprecated
  * Use `fire` from `hono/service-worker` instead.
  * ```ts
  * import { Hono } from 'hono'
  * import { fire } from 'hono/service-worker'
  *
  * const app = new Hono()
  * // ...
  * fire(app)
  * ```
  * @see https://hono.dev/docs/api/hono#fire
  * @see https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
  * @see https://developers.cloudflare.com/workers/reference/migrate-to-module-workers/
  */
  fire = /* @__PURE__ */ __name(() => {
    addEventListener("fetch", (event) => {
      event.respondWith(this.#dispatch(event.request, event, void 0, event.request.method));
    });
  }, "fire");
};

// node_modules/hono/dist/router/utils.js
var createNullObject = /* @__PURE__ */ __name(() => /* @__PURE__ */ Object.create(null), "createNullObject");

// node_modules/hono/dist/router/reg-exp-router/matcher.js
var emptyParam = [];
function match(method, path) {
  const matchers = this.buildAllMatchers();
  const match2 = /* @__PURE__ */ __name(((method2, path2) => {
    const matcher = matchers[method2] || matchers["ALL"];
    const staticMatch = matcher[2][path2];
    if (staticMatch) return staticMatch;
    const match3 = path2.match(matcher[0]);
    if (!match3) return [[], emptyParam];
    const index = match3.indexOf("", 1);
    return [matcher[1][index], match3];
  }), "match");
  this.match = match2;
  return match2(method, path);
}
__name(match, "match");

// node_modules/hono/dist/router/reg-exp-router/node.js
var LABEL_REG_EXP_STR = "[^/]+";
var ONLY_WILDCARD_REG_EXP_STR = "[^]*";
var TAIL_WILDCARD_REG_EXP_STR = "(?:|/[^]*)";
var PATH_ERROR = /* @__PURE__ */ Symbol();
var regExpMetaChars = /* @__PURE__ */ new Set(".\\+*[^]$()");
function compareKey(a, b2) {
  if (a.length === 1) return b2.length === 1 ? a < b2 ? -1 : 1 : -1;
  if (b2.length === 1) return 1;
  if (a === "[^]*" || a === "(?:|/[^]*)") return b2 === "[^]*" ? -1 : 1;
  else if (b2 === "[^]*" || b2 === "(?:|/[^]*)") return -1;
  if (a === "[^/]+") return 1;
  else if (b2 === "[^/]+") return -1;
  return a.length === b2.length ? a < b2 ? -1 : 1 : b2.length - a.length;
}
__name(compareKey, "compareKey");
var Node = class Node2 {
  static {
    __name(this, "Node");
  }
  #index;
  #varIndex;
  #children = createNullObject();
  insert(tokens, index, paramMap, context, keys) {
    let node = this;
    for (let i = 0, len = tokens.length; i < len; i++) {
      const token = tokens[i];
      const pattern = token.length === 1 ? token === "*" ? i === len - 1 ? [
        "",
        "",
        ONLY_WILDCARD_REG_EXP_STR
      ] : [
        "",
        "",
        LABEL_REG_EXP_STR
      ] : null : token === "/*" ? [
        "",
        "",
        TAIL_WILDCARD_REG_EXP_STR
      ] : token.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
      let nextNode;
      if (pattern) {
        const name = pattern[1];
        let regexpStr = pattern[2] || "[^/]+";
        if (name && pattern[2]) {
          if (new RegExp(regexpStr).test("")) throw PATH_ERROR;
          regexpStr = regexpStr.replace(/^\((?!\?:)(?=[^)]+\)$)/, "(?:");
          if (/\((?!\?:)/.test(regexpStr)) throw PATH_ERROR;
          if (regexpStr.length === 1 && regExpMetaChars.has(regexpStr)) throw PATH_ERROR;
        }
        keys.push(regexpStr);
        nextNode = node.#children[regexpStr];
        if (!nextNode) {
          if (regexpStr !== "[^]*" && regexpStr !== "(?:|/[^]*)") {
            for (const k in node.#children) if ((regexpStr.length > 1 || k.length > 1) && k !== "[^]*" && k !== "(?:|/[^]*)") throw PATH_ERROR;
          }
          nextNode = node.#children[regexpStr] = new Node2();
        }
        if (name !== "") {
          nextNode.#varIndex ??= context.varIndex++;
          paramMap.push([name, nextNode.#varIndex]);
        }
      } else {
        keys.push(token);
        nextNode = node.#children[token];
        if (!nextNode) {
          for (const k in node.#children) if (k.length > 1 && k !== "[^]*" && k !== "(?:|/[^]*)") throw PATH_ERROR;
          nextNode = node.#children[token] = new Node2();
        }
      }
      node = nextNode;
    }
    if (node.#index !== void 0) throw PATH_ERROR;
    node.#index = index;
  }
  buildRegExpStr() {
    const strList = Object.keys(this.#children).sort(compareKey).map((k) => {
      const c = this.#children[k];
      const childStr = c.buildRegExpStr();
      return childStr === "" ? "" : (typeof c.#varIndex === "number" ? `(${k})@${c.#varIndex}` : regExpMetaChars.has(k) ? `\\${k}` : k) + childStr;
    }).filter(Boolean);
    if (typeof this.#index === "number" && this.#index !== -1) strList.unshift(`#${this.#index}`);
    if (strList.length === 0) return "";
    if (strList.length === 1) return strList[0];
    return "(?:" + strList.join("|") + ")";
  }
};

// node_modules/hono/dist/router/reg-exp-router/trie.js
var Trie = class {
  static {
    __name(this, "Trie");
  }
  #context = { varIndex: 0 };
  #root = new Node();
  #index = 0;
  paths = createNullObject();
  insert(path, isStatic) {
    const keys = [];
    if (isStatic) {
      this.#root.insert(path.split(""), -1, [], this.#context, keys);
      this.paths[path] = [
        -1,
        [],
        keys
      ];
      return;
    }
    const paramAssoc = [];
    const groups = [];
    let markedPath = path;
    for (let i = 0; ; ) {
      let replaced = false;
      markedPath = markedPath.replace(/\{(?:\{[\d,]+\}|[^}])+\}/g, (m) => {
        const mark = `@\\${i}`;
        groups[i] = [mark, m];
        i++;
        replaced = true;
        return mark;
      });
      if (!replaced) break;
    }
    const tokens = markedPath.match(/(?::[^\/]+)|(?:\/\*$)|./gs) || [];
    for (let i = groups.length - 1; i >= 0; i--) {
      const [mark] = groups[i];
      for (let j = tokens.length - 1; j >= 0; j--) if (tokens[j].indexOf(mark) !== -1) {
        tokens[j] = tokens[j].replace(mark, groups[i][1]);
        break;
      }
    }
    this.#root.insert(tokens, this.#index, paramAssoc, this.#context, keys);
    this.paths[path] = [
      this.#index++,
      paramAssoc,
      keys
    ];
  }
  buildRegExp() {
    let regexp = this.#root.buildRegExpStr();
    if (regexp === "") return [
      /^$/,
      [],
      []
    ];
    let captureIndex = 0;
    const indexReplacementMap = [];
    const paramReplacementMap = [];
    regexp = regexp.replace(/#(\d+)|@(\d+)|\.\*\$/g, (_, handlerIndex, paramIndex) => {
      if (handlerIndex !== void 0) {
        indexReplacementMap[++captureIndex] = Number(handlerIndex);
        return "$()";
      }
      if (paramIndex !== void 0) {
        paramReplacementMap[Number(paramIndex)] = ++captureIndex;
        return "";
      }
      return "";
    });
    return [
      new RegExp(`^${regexp}`),
      indexReplacementMap,
      paramReplacementMap
    ];
  }
};

// node_modules/hono/dist/router/reg-exp-router/router.js
function endsWithWildcard(keys) {
  const tail = keys[keys.length - 1];
  return tail === "[^]*" || tail === "(?:|/[^]*)";
}
__name(endsWithWildcard, "endsWithWildcard");
function covers(wildcard, target) {
  const last = wildcard.length - 1;
  for (let i = 0; i < last; i++) if (wildcard[i] !== target[i]) return false;
  return wildcard[last] === "[^]*" || target.length === last || target[last] === "/";
}
__name(covers, "covers");
var RegExpRouter = class {
  static {
    __name(this, "RegExpRouter");
  }
  name = "RegExpRouter";
  #handlers;
  #tries;
  constructor() {
    this.#handlers = { ["ALL"]: [] };
    this.#tries = { ["ALL"]: new Trie() };
  }
  #insertPath(method, path) {
    try {
      this.#tries[method].insert(path, !/\*|\/:/.test(path));
    } catch (e) {
      throw e === PATH_ERROR ? new UnsupportedPathError(path) : e;
    }
  }
  add(method, path, handler) {
    const handlers = this.#handlers;
    if (!handlers) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    const tries = this.#tries;
    if (!handlers[method]) {
      tries[method] = new Trie();
      handlers[method] = [...handlers["ALL"]];
      for (const p in tries["ALL"].paths) this.#insertPath(method, p);
    }
    if (path === "/*") path = "*";
    const methods = method === "ALL" ? Object.keys(handlers) : [method];
    const paths = checkOptionalParameter(path) || [path];
    for (const path2 of paths) for (const m of methods) {
      if (!tries[m].paths[path2]) this.#insertPath(m, path2);
      handlers[m].push([handler, path2]);
    }
  }
  match = match;
  buildAllMatchers() {
    const matchers = createNullObject();
    for (const method of Object.keys(this.#handlers)) matchers[method] = this.#buildMatcher(method);
    this.#handlers = this.#tries = void 0;
    return matchers;
  }
  #buildMatcher(method) {
    const handlers = this.#handlers[method];
    const trie = this.#tries[method];
    const staticMap = createNullObject();
    const handlerData = [];
    const [regexp, indexReplacementMap, paramReplacementMap] = trie.buildRegExp();
    const own = createNullObject();
    const entries = handlers.map(([h, p], i) => {
      (own[p] ??= []).push(i);
      return [h, trie.paths[p][1].reduceRight((map, [key, varIndex]) => {
        map[key] = paramReplacementMap[varIndex];
        return map;
      }, createNullObject())];
    });
    const wildcards = Object.keys(own).filter((p) => endsWithWildcard(trie.paths[p][2]));
    for (const path in trie.paths) {
      const [index, , keys] = trie.paths[path];
      const indexes = [...own[path]];
      for (const p of wildcards) if (p !== path && covers(trie.paths[p][2], keys)) indexes.push(...own[p]);
      const data = indexes.sort((a, b2) => a - b2).map((i) => entries[i]);
      if (index === -1) {
        const last = Math.max(-1, ...data.flatMap(([, map]) => Object.values(map)));
        staticMap[path] = [data, last === -1 ? emptyParam : path.match(regexp).slice(0, last + 1)];
      } else handlerData[index] = data;
    }
    return [
      regexp,
      indexReplacementMap.map((i) => handlerData[i]),
      staticMap
    ];
  }
};

// node_modules/hono/dist/router/smart-router/router.js
var SmartRouter = class {
  static {
    __name(this, "SmartRouter");
  }
  name = "SmartRouter";
  #routers = [];
  #routes = [];
  constructor(init) {
    this.#routers = init.routers;
  }
  add(method, path, handler) {
    if (!this.#routes) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    this.#routes.push([
      method,
      path,
      handler
    ]);
  }
  match(method, path) {
    if (!this.#routes) throw new Error("Fatal error");
    const routers = this.#routers;
    const routes = this.#routes;
    const len = routers.length;
    let i = 0;
    let res;
    for (; i < len; i++) {
      const router = routers[i];
      try {
        for (let i2 = 0, len2 = routes.length; i2 < len2; i2++) router.add(...routes[i2]);
        res = router.match(method, path);
      } catch (e) {
        if (e instanceof UnsupportedPathError) continue;
        throw e;
      }
      this.match = router.match.bind(router);
      this.#routers = [router];
      this.#routes = void 0;
      break;
    }
    if (i === len) throw new Error("Fatal error");
    this.name = `SmartRouter + ${this.activeRouter.name}`;
    return res;
  }
  get activeRouter() {
    if (this.#routes || this.#routers.length !== 1) throw new Error("No active router has been determined yet.");
    return this.#routers[0];
  }
};

// node_modules/hono/dist/router/trie-router/node.js
var emptyParams = createNullObject();
var order = 0;
var Node3 = class Node4 {
  static {
    __name(this, "Node");
  }
  #methods = [];
  #children = createNullObject();
  #patterns = [];
  #pattern;
  #params = emptyParams;
  insert(method, path, handler) {
    let curNode = this;
    const parts = splitRoutingPath(path);
    const possibleKeys = /* @__PURE__ */ new Set();
    let i = 0;
    for (const p of parts) {
      const nextP = parts[++i];
      const pattern = getPattern(p, nextP) || (nextP === void 0 && p && p.indexOf("*") === p.length - 1 ? p : null);
      const isParam = Array.isArray(pattern);
      const key = isParam ? pattern[0] : pattern || p;
      const child = curNode.#children[key] ||= new Node4();
      if (pattern && !child.#pattern) {
        child.#pattern = pattern;
        curNode.#patterns.push(child);
      }
      curNode = child;
      if (isParam) possibleKeys.add(pattern[1]);
    }
    const methodMap = createNullObject();
    methodMap[method] = {
      handler,
      possibleKeys: [...possibleKeys],
      score: ++order
    };
    curNode.#methods.push(methodMap);
  }
  #pushHandlerSets(handlerSets, node, method, nodeParams, params) {
    for (let i = 0, len = node.#methods.length; i < len; i++) {
      const m = node.#methods[i];
      const handlerSet = m[method] || m["ALL"];
      if (handlerSet) {
        handlerSet.params = createNullObject();
        handlerSets.push(handlerSet);
        for (let i2 = 0, len2 = handlerSet.possibleKeys.length; i2 < len2; i2++) {
          const key = handlerSet.possibleKeys[i2];
          handlerSet.params[key] = params?.[key] && !i2 ? params[key] : nodeParams[key] ?? params?.[key];
        }
      }
    }
  }
  search(method, path) {
    const handlerSets = [];
    this.#params = emptyParams;
    let curNodes = [this];
    const parts = splitPath(path);
    const curNodesQueue = [];
    const len = parts.length;
    let partOffsets = null;
    for (let i = 0; i < len; i++) {
      const part = parts[i];
      const isLast = i === len - 1;
      const tempNodes = [];
      for (let j = 0, len2 = curNodes.length; j < len2; j++) {
        const node = curNodes[j];
        const nextNode = node.#children[part];
        if (nextNode) {
          nextNode.#params = node.#params;
          if (isLast) {
            if (nextNode.#children["*"]) this.#pushHandlerSets(handlerSets, nextNode.#children["*"], method, node.#params);
            this.#pushHandlerSets(handlerSets, nextNode, method, node.#params);
          } else tempNodes.push(nextNode);
        }
        for (const child of node.#patterns) {
          const pattern = child.#pattern;
          const params = node.#params === emptyParams ? {} : { ...node.#params };
          if (typeof pattern === "string") {
            if (pattern === "*" || part.startsWith(pattern.slice(0, -1))) {
              this.#pushHandlerSets(handlerSets, child, method, node.#params);
              if (pattern === "*" && part !== "") {
                child.#params = params;
                tempNodes.push(child);
              }
            }
            continue;
          }
          const [, name, matcher] = pattern;
          if (!part && matcher === true) continue;
          if (matcher !== true) {
            if (!partOffsets) {
              partOffsets = [];
              let offset = path[0] === "/" ? 1 : 0;
              for (let p = 0; p < len; p++) {
                partOffsets[p] = offset;
                offset += parts[p].length + 1;
              }
            }
            const restPathString = path.slice(partOffsets[i]);
            const m = matcher.exec(restPathString);
            if (m) {
              if (!Object.hasOwn(params, name)) params[name] = m[0];
              this.#pushHandlerSets(handlerSets, child, method, node.#params, params);
              if (m[0].length === restPathString.length && child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, node.#params, params);
              for (const _ in child.#children) {
                child.#params = params;
                const componentCount = m[0].match(/\//g)?.length ?? 0;
                (curNodesQueue[componentCount] ||= []).push(child);
                break;
              }
              continue;
            }
          }
          if (matcher === true || matcher.test(part)) {
            if (!Object.hasOwn(params, name)) params[name] = part;
            if (isLast) {
              this.#pushHandlerSets(handlerSets, child, method, params, node.#params);
              if (child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, params, node.#params);
            } else {
              child.#params = params;
              tempNodes.push(child);
            }
          }
        }
      }
      const shifted = curNodesQueue.shift();
      curNodes = shifted ? tempNodes.concat(shifted) : tempNodes;
    }
    if (handlerSets[1]) handlerSets.sort((a, b2) => {
      return a.score - b2.score;
    });
    return [handlerSets.map(({ handler, params }) => [handler, params])];
  }
};

// node_modules/hono/dist/router/trie-router/router.js
var TrieRouter = class {
  static {
    __name(this, "TrieRouter");
  }
  name = "TrieRouter";
  #node = new Node3();
  add(method, path, handler) {
    for (const result of checkOptionalParameter(path) || [path]) this.#node.insert(method, result, handler);
  }
  match(method, path) {
    return this.#node.search(method, path);
  }
};

// node_modules/hono/dist/hono.js
var Hono3 = class extends Hono {
  static {
    __name(this, "Hono");
  }
  /**
  * Creates an instance of the Hono class.
  *
  * @param options - Optional configuration options for the Hono instance.
  */
  constructor(options = {}) {
    super(options);
    this.router = options.router ?? new SmartRouter({ routers: [new RegExpRouter(), new TrieRouter()] });
  }
};

// src/apperr/codes.ts
var ErrorCodes = {
  Unauthorized: "AUTH_REQUIRED",
  AuthTokenExpired: "AUTH_TOKEN_EXPIRED",
  AuthSessionRevoked: "AUTH_SESSION_REVOKED",
  AuthInvalidSignature: "AUTH_INVALID_SIGNATURE",
  Forbidden: "FORBIDDEN_ROLE",
  PlanUpgrade: "FORBIDDEN_PLAN",
  ForbiddenWorkspace: "FORBIDDEN_WORKSPACE_ACCESS",
  NotFound: "RESOURCE_NOT_FOUND",
  Validation: "VALIDATION_ERROR",
  InvalidJSON: "INVALID_JSON",
  PayloadTooLarge: "PAYLOAD_TOO_LARGE",
  UnsupportedMediaType: "UNSUPPORTED_MEDIA_TYPE",
  CSRFMismatch: "CSRF_MISMATCH",
  StaleVersion: "CONFLICT_STALE_VERSION",
  Conflict: "CONFLICT_DUPLICATE",
  IdempotencyConflict: "IDEMPOTENCY_CONFLICT",
  RateLimited: "RATE_LIMIT_EXCEEDED",
  QuotaExceeded: "QUOTA_FLIPBOOK_LIMIT_REACHED",
  QuotaFlipbookLimit: "QUOTA_FLIPBOOK_LIMIT_REACHED",
  QuotaStorageExceeded: "QUOTA_STORAGE_EXCEEDED",
  QuotaSeatLimitReached: "QUOTA_SEAT_LIMIT_REACHED",
  OrgBillingFrozen: "ORG_BILLING_FROZEN",
  MemberSuspended: "MEMBER_SUSPENDED",
  AccountSuspended: "ACCOUNT_SUSPENDED",
  OAuthReconnect: "OAUTH_RECONNECT_REQUIRED",
  AdminTransferReq: "ADMIN_TRANSFER_REQUIRED",
  AlreadyMember: "ALREADY_A_MEMBER",
  InvitePending: "INVITE_ALREADY_PENDING",
  EmailMismatch: "EMAIL_MISMATCH",
  InvalidToken: "INVALID_TOKEN",
  InvalidPasscode: "INVALID_PASSCODE",
  SeatLimitBelowUse: "SEAT_LIMIT_BELOW_USAGE",
  BillingPastDue: "BILLING_PAST_DUE",
  Internal: "INTERNAL_ERROR",
  ServiceUnavailable: "SERVICE_UNAVAILABLE",
  UpstreamTimeout: "UPSTREAM_TIMEOUT",
  WebhookSignatureInvalid: "WEBHOOK_SIGNATURE_INVALID",
  WebhookNotConfigured: "WEBHOOK_NOT_CONFIGURED",
  ClientClosedRequest: "CLIENT_CLOSED_REQUEST"
};
function isRetryableCode(code, status) {
  if (code === ErrorCodes.RateLimited || code === ErrorCodes.ServiceUnavailable || code === ErrorCodes.UpstreamTimeout || code === ErrorCodes.StaleVersion) {
    return true;
  }
  return status === 429 || status === 502 || status === 503 || status === 504;
}
__name(isRetryableCode, "isRetryableCode");

// src/apperr/error.ts
var AppError = class extends Error {
  static {
    __name(this, "AppError");
  }
  code;
  status;
  details;
  meta;
  retryAfter;
  retryableOverride;
  cause;
  constructor(options) {
    super(options.message);
    this.name = "AppError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.meta = options.meta;
    this.cause = options.cause;
    this.retryAfter = options.retryAfter;
    this.retryableOverride = options.retryable;
  }
  withMeta(key, value) {
    if (!this.meta) this.meta = {};
    this.meta[key] = value;
    return this;
  }
  isRetryable() {
    if (this.retryableOverride !== void 0) return this.retryableOverride;
    return isRetryableCode(this.code, this.status);
  }
};
function validationError(message2, fields = []) {
  const normalized = fields.map((f) => ({
    ...f,
    code: f.code || "INVALID_VALUE"
  }));
  return new AppError({
    status: 422,
    code: ErrorCodes.Validation,
    message: message2,
    details: normalized.length > 0 ? normalized : void 0
  });
}
__name(validationError, "validationError");
function badRequest(message2) {
  return new AppError({ status: 400, code: ErrorCodes.Validation, message: message2 });
}
__name(badRequest, "badRequest");
function invalidJson(message2 = "Malformed JSON request payload.") {
  return new AppError({ status: 400, code: ErrorCodes.InvalidJSON, message: message2 });
}
__name(invalidJson, "invalidJson");
function payloadTooLarge(message2 = "Request body exceeds maximum allowed size.") {
  return new AppError({ status: 413, code: ErrorCodes.PayloadTooLarge, message: message2 });
}
__name(payloadTooLarge, "payloadTooLarge");
function unauthorized(message2 = "Authentication required. Provide a valid Bearer token.") {
  return new AppError({ status: 401, code: ErrorCodes.Unauthorized, message: message2 });
}
__name(unauthorized, "unauthorized");
function forbidden(code = ErrorCodes.Forbidden, message2 = "Forbidden.") {
  return new AppError({ status: 403, code, message: message2 });
}
__name(forbidden, "forbidden");
function notFound(message2 = "Resource not found.") {
  return new AppError({ status: 404, code: ErrorCodes.NotFound, message: message2 });
}
__name(notFound, "notFound");
function conflict(code = ErrorCodes.Conflict, message2 = "Conflict.") {
  return new AppError({ status: 409, code, message: message2 });
}
__name(conflict, "conflict");
function staleVersion(message2 = "This item was updated elsewhere. Review changes and retry.", currentVersion = 0) {
  return new AppError({
    status: 409,
    code: ErrorCodes.StaleVersion,
    message: message2
  }).withMeta("currentVersion", currentVersion);
}
__name(staleVersion, "staleVersion");
function rateLimited(retryAfterSeconds, message2 = "Too many requests. Please slow down.") {
  const safeRetry = Math.max(1, Math.floor(retryAfterSeconds));
  return new AppError({
    status: 429,
    code: ErrorCodes.RateLimited,
    message: message2,
    retryAfter: safeRetry
  }).withMeta("retryAfterSeconds", safeRetry);
}
__name(rateLimited, "rateLimited");
function webhookSignatureInvalid(message2 = "Invalid webhook signature.") {
  return new AppError({ status: 401, code: ErrorCodes.WebhookSignatureInvalid, message: message2 });
}
__name(webhookSignatureInvalid, "webhookSignatureInvalid");
function serviceUnavailable(message2 = "Service temporarily unavailable.", cause) {
  return new AppError({ status: 503, code: ErrorCodes.ServiceUnavailable, message: message2, cause });
}
__name(serviceUnavailable, "serviceUnavailable");
function internalError(message2 = "An unexpected internal error occurred.", cause) {
  return new AppError({ status: 500, code: ErrorCodes.Internal, message: message2, cause });
}
__name(internalError, "internalError");
function asAppError(err) {
  if (err instanceof AppError) return err;
  return internalError("An unexpected internal error occurred.", err);
}
__name(asAppError, "asAppError");

// src/config/env.ts
function splitCsv(raw2) {
  if (!raw2) return [];
  return raw2.split(",").map((entry) => entry.trim().replace(/\/+$/, "")).filter((entry) => entry.length > 0);
}
__name(splitCsv, "splitCsv");
function stripTrailingSlash(raw2) {
  return (raw2 ?? "").trim().replace(/\/+$/, "");
}
__name(stripTrailingSlash, "stripTrailingSlash");
function deriveClerkIssuerFromPublishableKey(pk) {
  const trimmed = (pk ?? "").trim();
  let encoded = "";
  if (trimmed.startsWith("pk_test_")) {
    encoded = trimmed.slice("pk_test_".length);
  } else if (trimmed.startsWith("pk_live_")) {
    encoded = trimmed.slice("pk_live_".length);
  } else {
    return "";
  }
  if (!encoded) return "";
  try {
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = atob(padded).trim().replace(/\$$/, "");
    if (!decoded || !decoded.includes(".")) return "";
    return `https://${decoded}`;
  } catch {
    return "";
  }
}
__name(deriveClerkIssuerFromPublishableKey, "deriveClerkIssuerFromPublishableKey");
function isR2PresignConfigured(cfg) {
  return Boolean(
    cfg.r2AccountId && cfg.r2AccessKeyId && cfg.r2SecretAccessKey && cfg.r2BucketName
  );
}
__name(isR2PresignConfigured, "isR2PresignConfigured");
function loadConfig(env) {
  const appOrigin = stripTrailingSlash(env.APP_ORIGIN);
  const authorizedParties = splitCsv(env.CLERK_AUTHORIZED_PARTIES);
  if (authorizedParties.length === 0 && appOrigin) {
    authorizedParties.push(appOrigin);
  }
  let clerkIssuerUrl = stripTrailingSlash(env.CLERK_ISSUER_URL);
  const clerkJwksUrl = (env.CLERK_JWKS_URL ?? "").trim();
  if (!clerkIssuerUrl && !clerkJwksUrl) {
    clerkIssuerUrl = deriveClerkIssuerFromPublishableKey(env.CLERK_PUBLISHABLE_KEY);
  }
  return {
    env: (env.NODE_ENV ?? "development").trim() || "development",
    appOrigin,
    corsAllowedOrigins: splitCsv(env.CORS_ALLOWED_ORIGINS),
    clerkSecretKey: (env.CLERK_SECRET_KEY ?? "").trim(),
    clerkIssuerUrl,
    clerkJwksUrl,
    clerkWebhookSigningSecret: (env.CLERK_WEBHOOK_SIGNING_SECRET ?? "").trim(),
    clerkAuthorizedParties: authorizedParties,
    adminUserIds: splitCsv(env.ADMIN_USER_IDS),
    r2AccountId: (env.R2_ACCOUNT_ID ?? "").trim(),
    r2AccessKeyId: (env.R2_ACCESS_KEY_ID ?? "").trim(),
    r2SecretAccessKey: (env.R2_SECRET_ACCESS_KEY ?? "").trim(),
    r2BucketName: (env.R2_BUCKET_NAME ?? "").trim(),
    r2PublicBaseUrl: stripTrailingSlash(env.R2_PUBLIC_BASE_URL),
    r2Region: (env.R2_REGION ?? "auto").trim() || "auto",
    cloudflareAccountId: (env.CLOUDFLARE_ACCOUNT_ID ?? "").trim(),
    cloudflareApiToken: (env.CLOUDFLARE_API_TOKEN ?? "").trim(),
    aiGatewayId: (env.AI_GATEWAY_ID ?? "").trim(),
    turnstileSecretKey: (env.TURNSTILE_SECRET_KEY ?? "").trim(),
    razorpayKeyId: (env.RAZORPAY_KEY_ID ?? "").trim(),
    razorpayKeySecret: (env.RAZORPAY_KEY_SECRET ?? "").trim(),
    razorpayWebhookSecret: (env.RAZORPAY_WEBHOOK_SECRET ?? "").trim(),
    assetSigningSecret: (env.ASSET_SIGNING_SECRET ?? "").trim(),
    shareCookieSecret: (env.SHARE_COOKIE_SECRET ?? "").trim(),
    workerEnqueueUrl: (env.WORKER_ENQUEUE_URL ?? "").trim(),
    workerSharedSecret: (env.WORKER_SHARED_SECRET ?? "").trim(),
    maxBodyBytes: 2 * 1024 * 1024
  };
}
__name(loadConfig, "loadConfig");

// node_modules/jose/dist/webapi/lib/buffer_utils.js
var encoder = new TextEncoder();
var decoder = new TextDecoder();
var strictDecoder = new TextDecoder("utf-8", { fatal: true });
var UINT32_RANGE = 2 ** 32;
function concat(...buffers) {
  const size2 = buffers.reduce((acc, { length }) => acc + length, 0), buf = new Uint8Array(size2);
  let i = 0;
  for (const buffer2 of buffers)
    buf.set(buffer2, i), i += buffer2.length;
  return buf;
}
__name(concat, "concat");
var NON_ASCII = /[^\x00-\x7f]/;
function encode(string) {
  if (typeof string == "string" && string.length >= 128) {
    if (NON_ASCII.test(string))
      throw new TypeError("non-ASCII string encountered in encode()");
    return encoder.encode(string);
  }
  const bytes = new Uint8Array(string.length);
  for (let i = 0; i < string.length; i++) {
    const code = string.charCodeAt(i);
    if (code > 127)
      throw new TypeError("non-ASCII string encountered in encode()");
    bytes[i] = code;
  }
  return bytes;
}
__name(encode, "encode");
function decodeBase64(encoded, url = false) {
  if (Uint8Array.fromBase64)
    return Uint8Array.fromBase64(encoded, { alphabet: url ? "base64url" : "base64" });
  if (url) {
    if (encoded.includes("+") || encoded.includes("/"))
      throw new TypeError("Invalid base64url");
    encoded = encoded.replace(/-/g, "+").replace(/_/g, "/");
  }
  const binary = atob(encoded), bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++)
    bytes[i] = binary.charCodeAt(i);
  return bytes;
}
__name(decodeBase64, "decodeBase64");

// node_modules/jose/dist/webapi/util/errors.js
var JOSEError = class extends Error {
  static {
    __name(this, "JOSEError");
  }
  static code = "ERR_JOSE_GENERIC";
  code = "ERR_JOSE_GENERIC";
  constructor(message2, options) {
    super(message2, options), this.name = this.constructor.name, Error.captureStackTrace?.(this, this.constructor);
  }
};
var JWTClaimValidationFailed = class extends JOSEError {
  static {
    __name(this, "JWTClaimValidationFailed");
  }
  static code = "ERR_JWT_CLAIM_VALIDATION_FAILED";
  code = "ERR_JWT_CLAIM_VALIDATION_FAILED";
  claim;
  reason;
  payload;
  constructor(message2, payload, claim = "unspecified", reason = "unspecified") {
    super(message2, { cause: { claim, reason, payload } }), this.claim = claim, this.reason = reason, this.payload = payload;
  }
};
var JWTExpired = class extends JOSEError {
  static {
    __name(this, "JWTExpired");
  }
  static code = "ERR_JWT_EXPIRED";
  code = "ERR_JWT_EXPIRED";
  claim;
  reason;
  payload;
  constructor(message2, payload, claim = "unspecified", reason = "unspecified") {
    super(message2, { cause: { claim, reason, payload } }), this.claim = claim, this.reason = reason, this.payload = payload;
  }
};
var JOSEAlgNotAllowed = class extends JOSEError {
  static {
    __name(this, "JOSEAlgNotAllowed");
  }
  static code = "ERR_JOSE_ALG_NOT_ALLOWED";
  code = "ERR_JOSE_ALG_NOT_ALLOWED";
};
var JOSENotSupported = class extends JOSEError {
  static {
    __name(this, "JOSENotSupported");
  }
  static code = "ERR_JOSE_NOT_SUPPORTED";
  code = "ERR_JOSE_NOT_SUPPORTED";
};
var JWSInvalid = class extends JOSEError {
  static {
    __name(this, "JWSInvalid");
  }
  static code = "ERR_JWS_INVALID";
  code = "ERR_JWS_INVALID";
};
var JWTInvalid = class extends JOSEError {
  static {
    __name(this, "JWTInvalid");
  }
  static code = "ERR_JWT_INVALID";
  code = "ERR_JWT_INVALID";
};
var JWKSInvalid = class extends JOSEError {
  static {
    __name(this, "JWKSInvalid");
  }
  static code = "ERR_JWKS_INVALID";
  code = "ERR_JWKS_INVALID";
};
var JWKSNoMatchingKey = class extends JOSEError {
  static {
    __name(this, "JWKSNoMatchingKey");
  }
  static code = "ERR_JWKS_NO_MATCHING_KEY";
  code = "ERR_JWKS_NO_MATCHING_KEY";
  constructor(message2 = "no applicable key found in the JSON Web Key Set", options) {
    super(message2, options);
  }
};
var JWKSMultipleMatchingKeys = class extends JOSEError {
  static {
    __name(this, "JWKSMultipleMatchingKeys");
  }
  [Symbol.asyncIterator] = async function* () {
  };
  static code = "ERR_JWKS_MULTIPLE_MATCHING_KEYS";
  code = "ERR_JWKS_MULTIPLE_MATCHING_KEYS";
  constructor(message2 = "multiple matching keys found in the JSON Web Key Set", options) {
    super(message2, options);
  }
};
var JWSSignatureVerificationFailed = class extends JOSEError {
  static {
    __name(this, "JWSSignatureVerificationFailed");
  }
  static code = "ERR_JWS_SIGNATURE_VERIFICATION_FAILED";
  code = "ERR_JWS_SIGNATURE_VERIFICATION_FAILED";
  constructor(message2 = "signature verification failed", options) {
    super(message2, options);
  }
};

// node_modules/jose/dist/webapi/util/base64url.js
var invalid = "The input to be decoded is not correctly encoded.";
function decode(input) {
  try {
    return decodeBase64(typeof input == "string" ? input : decoder.decode(input), true);
  } catch (cause) {
    throw new TypeError(invalid, { cause });
  }
}
__name(decode, "decode");

// node_modules/jose/dist/webapi/lib/validate.js
function isObject(input) {
  if (typeof input != "object" || input === null || Object.prototype.toString.call(input) !== "[object Object]")
    return false;
  const prototype = Object.getPrototypeOf(input);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}
__name(isObject, "isObject");
function isJwkSet(input) {
  return isObject(input) && Array.isArray(input.keys) && Array.from(input.keys).every(isObject);
}
__name(isJwkSet, "isJwkSet");
function isDisjoint(...headers) {
  const parameters = /* @__PURE__ */ new Set();
  for (const header of headers)
    if (header)
      for (const parameter of Object.keys(header)) {
        if (parameters.has(parameter))
          return false;
        parameters.add(parameter);
      }
  return true;
}
__name(isDisjoint, "isDisjoint");
function decodeBase64url(value, label, ErrorClass) {
  try {
    return decode(value);
  } catch (cause) {
    throw new ErrorClass(`Failed to base64url decode the ${label}`, { cause });
  }
}
__name(decodeBase64url, "decodeBase64url");
function encodeAsciiMember(value, label, ErrorClass) {
  try {
    return encode(value);
  } catch (cause) {
    throw new ErrorClass(`The ${label} is not a valid base64url string`, { cause });
  }
}
__name(encodeAsciiMember, "encodeAsciiMember");
function parseJoseHeader(encodedProtectedHeader, ErrorClass, message2) {
  let parsed;
  try {
    parsed = JSON.parse(strictDecoder.decode(decode(encodedProtectedHeader)));
  } catch (cause) {
    throw new ErrorClass(message2, { cause });
  }
  if (!isObject(parsed))
    throw new ErrorClass(message2);
  return parsed;
}
__name(parseJoseHeader, "parseJoseHeader");
var JWS_RECOGNIZED = { __proto__: null, b64: true };
function validateAlgorithms(option, algorithms) {
  if (algorithms !== void 0 && (!Array.isArray(algorithms) || algorithms.some((s) => typeof s != "string")))
    throw new TypeError(`"${option}" option must be an array of strings`);
  return algorithms === void 0 ? void 0 : new Set(algorithms);
}
__name(validateAlgorithms, "validateAlgorithms");
function validateCrit(Err, recognizedDefault, recognizedOption, protectedHeader, joseHeader) {
  if (joseHeader.crit !== void 0 && protectedHeader?.crit === void 0)
    throw new Err('"crit" (Critical) Header Parameter MUST be integrity protected');
  if (!protectedHeader || protectedHeader.crit === void 0)
    return [];
  if (!Array.isArray(protectedHeader.crit) || protectedHeader.crit.length === 0 || protectedHeader.crit.some((input) => typeof input != "string" || input.length === 0))
    throw new Err('"crit" (Critical) Header Parameter MUST be an array of non-empty strings when present');
  const recognized = recognizedOption === void 0 ? recognizedDefault : { __proto__: null, ...recognizedOption, ...recognizedDefault };
  for (const parameter of protectedHeader.crit) {
    if (!(parameter in recognized))
      throw new JOSENotSupported(`Extension Header Parameter "${parameter}" is not recognized`);
    if (!Object.hasOwn(joseHeader, parameter) || joseHeader[parameter] === void 0)
      throw new Err(`Extension Header Parameter "${parameter}" is missing`);
    if (recognized[parameter] && (!Object.hasOwn(protectedHeader, parameter) || protectedHeader[parameter] === void 0))
      throw new Err(`Extension Header Parameter "${parameter}" MUST be integrity protected`);
  }
  return protectedHeader.crit;
}
__name(validateCrit, "validateCrit");
function validateB64(protectedHeader, extensions) {
  if (extensions.includes("b64")) {
    const b64 = protectedHeader.b64;
    if (typeof b64 != "boolean")
      throw new JWSInvalid('The "b64" (base64url-encode payload) Header Parameter must be a boolean');
    return b64;
  }
  return true;
}
__name(validateB64, "validateB64");

// node_modules/jose/dist/webapi/lib/key.js
var tag = /* @__PURE__ */ __name((key) => key[Symbol.toStringTag], "tag");
var jwkMatchesOp = /* @__PURE__ */ __name((entry, key, usage) => {
  const { alg } = entry;
  if (key.use !== void 0) {
    const expected = usage === "sign" || usage === "verify" ? "sig" : "enc";
    if (key.use !== expected)
      throw new TypeError(`Invalid key for this operation, its "use" must be "${expected}" when present`);
  }
  if (key.kty === "AKP" && key.alg === void 0)
    throw new TypeError('missing "alg" (Algorithm) Parameter value');
  if (key.alg !== void 0 && key.alg !== alg)
    throw new TypeError(`Invalid key for this operation, its "alg" must be "${alg}" when present`);
  if (Array.isArray(key.key_ops)) {
    const expectedKeyOp = usage === "encrypt" || usage === "decrypt" ? entry.ops?.[usage === "encrypt" ? 0 : 1] : usage;
    if (expectedKeyOp && !key.key_ops.includes(expectedKeyOp))
      throw new TypeError(`Invalid key for this operation, its "key_ops" must include "${expectedKeyOp}" when present`);
  }
}, "jwkMatchesOp");
async function prepareKey(entry, key, usage) {
  const { alg, secret } = entry, requiresPrivateKey = usage === "decrypt" || usage === "sign";
  if (secret && key instanceof Uint8Array)
    return key;
  let normalized, keyObject;
  if (isObject(key)) {
    if (normalized = normalizeJwk(key), typeof normalized.kty != "string")
      throw invalidKeyType(alg, key, secret);
    if (!(secret ? normalized.kty === "oct" && typeof normalized.k == "string" : normalized.kty !== "oct" && (requiresPrivateKey ? normalized.kty === "AKP" && typeof normalized.priv == "string" || typeof normalized.d == "string" : normalized.d === void 0 && normalized.priv === void 0)))
      throw new TypeError(secret ? 'JSON Web Key for symmetric algorithms must have JWK "kty" (Key Type) equal to "oct" and the JWK "k" (Key Value) present' : `JSON Web Key for this operation must be a ${requiresPrivateKey ? "private" : "public"} JWK`);
    if (jwkMatchesOp(entry, normalized, usage), normalized.kty === "oct")
      return decode(normalized.k);
    if (!Object.isFrozen(key)) {
      const { key_ops } = key;
      Array.isArray(key_ops) && Object.freeze(key_ops), Object.freeze(key);
    }
  } else {
    if (!isKeyLike(key))
      throw invalidKeyType(alg, key, secret);
    const expectedType = secret ? "secret" : requiresPrivateKey ? "private" : "public";
    if (key.type !== expectedType && (secret || ["secret", "public", "private"].includes(key.type)))
      throw new TypeError(`${tag(key)} instances must be of type "${expectedType}" for the ${alg} algorithm`);
    if (isCryptoKey(key))
      return key;
    if (keyObject = key, keyObject.type === "secret")
      return keyObject.export();
  }
  cache ||= /* @__PURE__ */ new WeakMap();
  const cacheKey = key;
  let cached = cache.get(cacheKey);
  if (cached?.[alg])
    return cached[alg];
  if (cached || cache.set(cacheKey, cached = {}), keyObject && typeof keyObject.toCryptoKey == "function") {
    const isPublic = keyObject.type === "public", crv = nist[keyObject.asymmetricKeyDetails?.namedCurve], params = entry.resolve?.({ crv, asymmetricKeyType: keyObject.asymmetricKeyType }) ?? entry.subtle;
    return cached[alg] = keyObject.toCryptoKey(params, isPublic, entry.usages[isPublic ? 0 : 1]);
  }
  return normalized ??= keyObject.export({ format: "jwk" }), normalized.alg = alg, cached[alg] = await jwkToKey(entry, normalized);
}
__name(prepareKey, "prepareKey");
var cache;
var nist = {
  __proto__: null,
  prime256v1: "P-256",
  secp384r1: "P-384",
  secp521r1: "P-521"
};
var isCryptoKey = /* @__PURE__ */ __name((key) => {
  if (key?.[Symbol.toStringTag] === "CryptoKey")
    return true;
  try {
    return key instanceof CryptoKey;
  } catch {
    return false;
  }
}, "isCryptoKey");
var isKeyObject = /* @__PURE__ */ __name((key) => key?.[Symbol.toStringTag] === "KeyObject", "isKeyObject");
var isKeyLike = /* @__PURE__ */ __name((key) => isCryptoKey(key) || isKeyObject(key), "isKeyLike");
function message(msg, actual, ...types2) {
  if (types2.length > 2) {
    const last = types2.pop();
    msg += `one of type ${types2.join(", ")}, or ${last}.`;
  } else types2.length === 2 ? msg += `one of type ${types2[0]} or ${types2[1]}.` : msg += `of type ${types2[0]}.`;
  return actual == null ? msg += ` Received ${actual}` : typeof actual == "function" && actual.name ? msg += ` Received function ${actual.name}` : typeof actual == "object" && actual != null && actual.constructor?.name && (msg += ` Received an instance of ${actual.constructor.name}`), msg;
}
__name(message, "message");
function invalidKeyType(alg, actual, secret) {
  const types2 = ["CryptoKey", "KeyObject", "JSON Web Key"];
  return secret && types2.push("Uint8Array"), new TypeError(message(`Key for the ${alg} algorithm must be `, actual, ...types2));
}
__name(invalidKeyType, "invalidKeyType");
var unusable = /* @__PURE__ */ __name((name, prop = "algorithm.name") => new TypeError(`CryptoKey does not support this operation, its ${prop} must be ${name}`), "unusable");
function checkUsage(key, usage) {
  if (usage && !key.usages.includes(usage))
    throw new TypeError(`CryptoKey does not support this operation, its usages must include ${usage}.`);
}
__name(checkUsage, "checkUsage");
function checkModulusLength(alg, key) {
  const { modulusLength } = key.algorithm;
  if (typeof modulusLength != "number" || modulusLength < 2048)
    throw new TypeError(`${alg} requires key modulusLength to be 2048 bits or larger`);
}
__name(checkModulusLength, "checkModulusLength");
function checkCryptoKey(key, expected, usage) {
  const algorithm = key.algorithm;
  if (algorithm.name !== expected.name)
    throw unusable(expected.name);
  if (expected.hash && algorithm.hash?.name !== expected.hash)
    throw unusable(expected.hash, "algorithm.hash");
  if (expected.namedCurve && algorithm.namedCurve !== expected.namedCurve)
    throw unusable(expected.namedCurve, "algorithm.namedCurve");
  if (expected.length !== void 0 && algorithm.length !== expected.length)
    throw unusable(expected.length, "algorithm.length");
  checkUsage(key, usage);
}
__name(checkCryptoKey, "checkCryptoKey");
function snapshotJwk(jwk) {
  return { __proto__: null, ...jwk };
}
__name(snapshotJwk, "snapshotJwk");
function normalizeJwk(jwk) {
  const normalized = snapshotJwk(jwk);
  if (normalized.ext !== void 0 && typeof normalized.ext != "boolean")
    throw new TypeError('"ext" (Extractable) Parameter must be a boolean');
  if (normalized.key_ops !== void 0) {
    const value = normalized.key_ops, keyOps = Array.isArray(value) ? [...value] : void 0;
    if (!keyOps || keyOps.some((operation) => typeof operation != "string") || new Set(keyOps).size !== keyOps.length)
      throw new TypeError('"key_ops" (Key Operations) Parameter must be an array of unique strings');
    normalized.key_ops = keyOps;
  }
  return normalized;
}
__name(normalizeJwk, "normalizeJwk");
async function jwkToKey(entry, jwk, extractable) {
  if (!entry.kty.includes(jwk.kty))
    throw new JOSENotSupported('Invalid or unsupported JWK "alg" (Algorithm) Parameter value');
  const algorithm = entry.resolve?.({ kty: jwk.kty, crv: jwk.crv }) ?? entry.subtle, isPrivate = !!(jwk.d || jwk.priv), keyData = { ...jwk, ext: extractable ?? jwk.ext };
  return keyData.kty !== "AKP" && delete keyData.alg, delete keyData.use, crypto.subtle.importKey("jwk", keyData, algorithm, keyData.ext ?? !isPrivate, jwk.key_ops ?? entry.usages[isPrivate ? 1 : 0]);
}
__name(jwkToKey, "jwkToKey");
async function rawKey(key, expected, usage, extractable = false) {
  return key instanceof Uint8Array && (key = await crypto.subtle.importKey("raw", key, expected, extractable, [usage])), checkCryptoKey(key, expected, usage), key;
}
__name(rawKey, "rawKey");

// node_modules/jose/dist/webapi/lib/key_descriptor.js
function table(entries) {
  const out = { __proto__: null };
  for (const alg in entries)
    out[alg] = { ...entries[alg], alg };
  return out;
}
__name(table, "table");

// node_modules/jose/dist/webapi/lib/jws_algorithms.js
var sig = [["verify"], ["sign"]];
function hmac(bits) {
  const subtle = { name: "HMAC", hash: `SHA-${bits}` };
  return { kty: ["oct"], secret: true, subtle, signing: subtle, usages: sig };
}
__name(hmac, "hmac");
function rsa(bits, saltLength) {
  const subtle = { name: saltLength ? "RSA-PSS" : "RSASSA-PKCS1-v1_5", hash: `SHA-${bits}` };
  return {
    kty: ["RSA"],
    subtle,
    signing: saltLength ? { ...subtle, saltLength } : subtle,
    usages: sig,
    minRsaBits: 2048
  };
}
__name(rsa, "rsa");
function ecdsa(crv, bits) {
  return {
    kty: ["EC"],
    crv,
    rawKeyFormats: ["raw"],
    subtle: { name: "ECDSA", namedCurve: crv },
    signing: { name: "ECDSA", hash: `SHA-${bits}` },
    usages: sig
  };
}
__name(ecdsa, "ecdsa");
function eddsa() {
  const subtle = { name: "Ed25519" };
  return {
    kty: ["OKP"],
    crv: "Ed25519",
    rawKeyFormats: ["raw"],
    subtle,
    signing: subtle,
    usages: sig
  };
}
__name(eddsa, "eddsa");
function mldsa(parameterSet) {
  const subtle = { name: `ML-DSA-${parameterSet}` };
  return {
    kty: ["AKP"],
    rawKeyFormats: ["raw-public", "raw-seed"],
    subtle,
    signing: subtle,
    usages: sig
  };
}
__name(mldsa, "mldsa");
var JWS = table({
  HS256: hmac(256),
  HS384: hmac(384),
  HS512: hmac(512),
  RS256: rsa(256),
  RS384: rsa(384),
  RS512: rsa(512),
  PS256: rsa(256, 32),
  PS384: rsa(384, 48),
  PS512: rsa(512, 64),
  ES256: ecdsa("P-256", 256),
  ES384: ecdsa("P-384", 384),
  ES512: ecdsa("P-521", 512),
  EdDSA: eddsa(),
  Ed25519: eddsa(),
  "ML-DSA-44": mldsa(44),
  "ML-DSA-65": mldsa(65),
  "ML-DSA-87": mldsa(87)
});
function jwsAlgorithm(alg) {
  const entry = typeof alg == "string" ? JWS[alg] : void 0;
  if (!entry)
    throw new JOSENotSupported(`alg ${alg} is not supported either by JOSE or your javascript runtime`);
  return entry;
}
__name(jwsAlgorithm, "jwsAlgorithm");

// node_modules/jose/dist/webapi/lib/jws_verify.js
function prepareVerify(options) {
  return [options && validateAlgorithms("algorithms", options.algorithms), options?.crit];
}
__name(prepareVerify, "prepareVerify");
function parseProtectedHeader(encodedProtectedHeader) {
  return encodedProtectedHeader === void 0 ? {} : parseJoseHeader(encodedProtectedHeader, JWSInvalid, "JWS Protected Header is invalid");
}
__name(parseProtectedHeader, "parseProtectedHeader");
function encodeCompactUnencodedPayload(payload) {
  try {
    return encode(payload);
  } catch (cause) {
    throw new JWSInvalid("JWS Compact Serialization payload must use only ASCII characters", {
      cause
    });
  }
}
__name(encodeCompactUnencodedPayload, "encodeCompactUnencodedPayload");
async function verifySignature(jws, shared, key, encodeUnencodedPayload, parsedProtected) {
  const { protected: encodedProtectedHeader, header, payload: inputPayload } = jws, protectedHeader = parsedProtected ?? parseProtectedHeader(encodedProtectedHeader);
  if (!isDisjoint(protectedHeader, header))
    throw new JWSInvalid("JWS Protected and JWS Unprotected Header Parameter names must be disjoint");
  const joseHeader = { ...protectedHeader, ...header }, b64 = validateB64(protectedHeader, validateCrit(JWSInvalid, JWS_RECOGNIZED, shared[1], protectedHeader, joseHeader)), { alg } = joseHeader;
  if (typeof alg != "string" || !alg)
    throw new JWSInvalid('JWS "alg" (Algorithm) Header Parameter missing or invalid');
  if (shared[0] && !shared[0].has(alg))
    throw new JOSEAlgNotAllowed('"alg" (Algorithm) Header Parameter value not allowed');
  if (b64) {
    if (typeof inputPayload != "string")
      throw new JWSInvalid("JWS Payload must be a string");
  } else if (typeof inputPayload != "string" && !(inputPayload instanceof Uint8Array))
    throw new JWSInvalid("JWS Payload must be a string or an Uint8Array instance");
  const signingPayload = b64 || typeof inputPayload != "string" ? inputPayload : encodeUnencodedPayload(inputPayload);
  let resolvedKey = false;
  typeof key == "function" && (key = await key(structuredClone(protectedHeader), structuredClone(jws)), resolvedKey = true);
  const entry = jwsAlgorithm(alg), signingInput = concat(encodedProtectedHeader !== void 0 ? encode(encodedProtectedHeader) : new Uint8Array(), encode("."), typeof signingPayload == "string" ? shared[2] ??= encodeAsciiMember(signingPayload, "payload", JWSInvalid) : signingPayload), signature = decodeBase64url(jws.signature, "signature", JWSInvalid), verificationKey = await prepareKey(entry, key, "verify"), cryptoKey = await rawKey(verificationKey, entry.subtle, "verify");
  entry.minRsaBits && checkModulusLength(entry.alg, cryptoKey);
  let verified = false;
  try {
    verified = await crypto.subtle.verify(entry.signing, cryptoKey, signature, signingInput);
  } catch (cause) {
    throw new JWSSignatureVerificationFailed(void 0, { cause });
  }
  if (!verified)
    throw new JWSSignatureVerificationFailed();
  const result = { payload: typeof signingPayload == "string" ? decodeBase64url(signingPayload, "payload", JWSInvalid) : signingPayload };
  return encodedProtectedHeader !== void 0 && (result.protectedHeader = protectedHeader), header !== void 0 && (result.unprotectedHeader = header), resolvedKey ? [{ ...result, key: verificationKey }, b64] : [result, b64];
}
__name(verifySignature, "verifySignature");
async function verifyCompact(jws, shared, key) {
  if (jws instanceof Uint8Array && (jws = decoder.decode(jws)), typeof jws != "string")
    throw new JWSInvalid("Compact JWS must be a string or Uint8Array");
  const { 0: protectedHeader, 1: payload, 2: signature, length } = jws.split(".");
  if (length !== 3)
    throw new JWSInvalid("Invalid Compact JWS");
  return verifySignature({ payload, protected: protectedHeader, signature }, shared, key, encodeCompactUnencodedPayload);
}
__name(verifyCompact, "verifyCompact");

// node_modules/jose/dist/webapi/lib/jwt_claims_set.js
var epoch = /* @__PURE__ */ __name((date) => Math.floor(date.getTime() / 1e3), "epoch");
var multipliers = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400,
  w: 604800,
  y: 31557600
};
var REGEX = /^(\+|\-)? ?(\d+|\d+\.\d+) ?(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)(?: (ago|from now))?$/i;
var checkFailed = "check_failed";
function invalidDuration() {
  throw new TypeError("Invalid time period format");
}
__name(invalidDuration, "invalidDuration");
function secs(str) {
  typeof str != "string" && invalidDuration();
  const matched = REGEX.exec(str);
  (!matched || matched[4] && matched[1]) && invalidDuration();
  const value = parseFloat(matched[2]), durationSeconds = Math.round(value * multipliers[matched[3][0].toLowerCase()]);
  return Number.isFinite(durationSeconds) || invalidDuration(), matched[1] === "-" || matched[4]?.toLowerCase() === "ago" ? -durationSeconds : durationSeconds;
}
__name(secs, "secs");
function validateInput(label, input) {
  if (!Number.isFinite(input))
    throw new TypeError(`Invalid ${label} input`);
  return input;
}
__name(validateInput, "validateInput");
var normalizeTyp = /* @__PURE__ */ __name((value) => {
  const normalized = value.toLowerCase();
  return value.includes("/") ? normalized : `application/${normalized}`;
}, "normalizeTyp");
var checkAudiencePresence = /* @__PURE__ */ __name((audPayload, audOption) => {
  if (typeof audOption == "string")
    audOption = [audOption];
  else if (!Array.isArray(audOption))
    return false;
  return typeof audPayload == "string" ? audOption.includes(audPayload) : Array.isArray(audPayload) ? audOption.some((aud) => typeof aud == "string" && audPayload.includes(aud)) : false;
}, "checkAudiencePresence");
function validateNumericDate(claimsSet, claim, required = false) {
  const value = claimsSet[claim];
  if (!(value === void 0 && !required)) {
    if (typeof value != "number")
      throw new JWTClaimValidationFailed(`"${claim}" claim must be a number`, claimsSet, claim, "invalid");
    return value;
  }
}
__name(validateNumericDate, "validateNumericDate");
function unexpectedClaim(claimsSet, claim) {
  throw new JWTClaimValidationFailed(`unexpected "${claim}" claim value`, claimsSet, claim, checkFailed);
}
__name(unexpectedClaim, "unexpectedClaim");
function validateClaimsSet(protectedHeader, claimsSetBytes, options = {}) {
  let claimsSet;
  try {
    claimsSet = JSON.parse(strictDecoder.decode(claimsSetBytes));
  } catch (cause) {
    throw new JWTInvalid("JWT Claims Set must be a top-level JSON object", { cause });
  }
  if (!isObject(claimsSet))
    throw new JWTInvalid("JWT Claims Set must be a top-level JSON object");
  const { typ } = options;
  if (typ !== void 0 && (typeof protectedHeader.typ != "string" || normalizeTyp(protectedHeader.typ) !== normalizeTyp(typ)))
    throw new JWTClaimValidationFailed('unexpected "typ" JWT header value', claimsSet, "typ", checkFailed);
  const { requiredClaims = [], issuer, subject, audience, maxTokenAge } = options, presenceCheck = [...requiredClaims];
  maxTokenAge !== void 0 && presenceCheck.push("iat"), audience !== void 0 && presenceCheck.push("aud"), subject !== void 0 && presenceCheck.push("sub"), issuer !== void 0 && presenceCheck.push("iss");
  for (const claim of new Set(presenceCheck.reverse()))
    if (!Object.hasOwn(claimsSet, claim))
      throw new JWTClaimValidationFailed(`missing required "${claim}" claim`, claimsSet, claim, "missing");
  issuer !== void 0 && !(Array.isArray(issuer) ? issuer : [issuer]).includes(claimsSet.iss) && unexpectedClaim(claimsSet, "iss"), subject !== void 0 && claimsSet.sub !== subject && unexpectedClaim(claimsSet, "sub"), audience !== void 0 && !checkAudiencePresence(claimsSet.aud, audience) && unexpectedClaim(claimsSet, "aud");
  const { clockTolerance } = options;
  let tolerance = 0;
  if (typeof clockTolerance == "string")
    tolerance = secs(clockTolerance);
  else if (clockTolerance !== void 0) {
    if (typeof clockTolerance != "number")
      throw new TypeError("Invalid clockTolerance option type");
    tolerance = clockTolerance;
  }
  if (validateInput("clockTolerance option", tolerance), tolerance < 0)
    throw new TypeError("Invalid clockTolerance option input");
  const { currentDate } = options, now = validateInput("currentDate option", epoch(currentDate === void 0 ? /* @__PURE__ */ new Date() : currentDate)), iat = validateNumericDate(claimsSet, "iat", maxTokenAge !== void 0), nbf = validateNumericDate(claimsSet, "nbf");
  if (nbf !== void 0 && nbf > now + tolerance)
    throw new JWTClaimValidationFailed('"nbf" claim timestamp check failed', claimsSet, "nbf", checkFailed);
  const exp = validateNumericDate(claimsSet, "exp");
  if (exp !== void 0 && exp <= now - tolerance)
    throw new JWTExpired('"exp" claim timestamp check failed', claimsSet, "exp", checkFailed);
  if (maxTokenAge !== void 0) {
    const age = now - iat, max = validateInput("maxTokenAge option", typeof maxTokenAge == "number" ? maxTokenAge : secs(maxTokenAge));
    if (max < 0)
      throw new TypeError("Invalid maxTokenAge option input");
    if (age - tolerance > max)
      throw new JWTExpired('"iat" claim timestamp check failed (too far in the past)', claimsSet, "iat", checkFailed);
    if (age < -tolerance)
      throw new JWTClaimValidationFailed('"iat" claim timestamp check failed (it should be in the past)', claimsSet, "iat", checkFailed);
  }
  return claimsSet;
}
__name(validateClaimsSet, "validateClaimsSet");

// node_modules/jose/dist/webapi/jwt/verify.js
async function jwtVerify(jwt, key, options) {
  const [verified, b64] = await verifyCompact(jwt, prepareVerify(options), key);
  if (!b64)
    throw new JWTInvalid("JWTs MUST NOT use unencoded payload");
  const payload = validateClaimsSet(verified.protectedHeader, verified.payload, options);
  return { ...verified, payload };
}
__name(jwtVerify, "jwtVerify");

// node_modules/jose/dist/webapi/jwks/local.js
function isUsableJWK(jwk, entry, alg, kid) {
  const { kty, key_ops: keyOps, ext, kid: jwkKid, alg: jwkAlg, use, crv } = jwk;
  return (ext === void 0 || typeof ext == "boolean") && (keyOps === void 0 || Array.isArray(keyOps) && keyOps.every((operation, index) => typeof operation == "string" && keyOps.indexOf(operation) === index) && keyOps.includes("verify")) && entry.kty.includes(kty) && (kid === void 0 || typeof kid == "string" && kid === jwkKid) && (jwkAlg === void 0 ? kty !== "AKP" : alg === jwkAlg) && (use === void 0 || use === "sig") && (!entry.crv || crv === entry.crv);
}
__name(isUsableJWK, "isUsableJWK");
async function importWithAlgCache(cache2, jwk, entry) {
  const cached = cache2.get(jwk) || cache2.set(jwk, {}).get(jwk), { alg } = entry;
  if (cached[alg] === void 0) {
    const pending = jwkToKey(entry, jwk, true).then((key) => {
      if (key.type !== "public")
        throw new JWKSInvalid("JSON Web Key Set members must be public keys");
      return cached[alg] = key, key;
    }).catch((error) => {
      throw cached[alg] === pending && delete cached[alg], error;
    });
    cached[alg] = pending;
  }
  return cached[alg];
}
__name(importWithAlgCache, "importWithAlgCache");
function createLocalJWKSet(jwks) {
  let snapshot;
  try {
    snapshot = structuredClone(jwks);
  } catch (cause) {
    throw new JWKSInvalid("JSON Web Key Set malformed", { cause });
  }
  if (!isJwkSet(snapshot))
    throw new JWKSInvalid("JSON Web Key Set malformed");
  const metadata = snapshot.keys.map((jwk) => {
    const normalized = snapshotJwk(jwk);
    return Array.isArray(normalized.key_ops) && (normalized.key_ops = [...normalized.key_ops]), normalized;
  }), cached = /* @__PURE__ */ new WeakMap();
  return Object.defineProperty(async (protectedHeader, token) => {
    const { alg, kid } = { ...protectedHeader, ...token?.header }, entry = typeof alg == "string" ? JWS[alg] : void 0;
    if (!entry || entry.secret)
      throw new JOSENotSupported('Unsupported "alg" value for a JSON Web Key Set');
    const candidates = snapshot.keys.filter((_, index) => isUsableJWK(metadata[index], entry, alg, kid)), { 0: jwk, length } = candidates;
    if (!length)
      throw new JWKSNoMatchingKey();
    if (length !== 1) {
      const error = new JWKSMultipleMatchingKeys();
      throw error[Symbol.asyncIterator] = async function* () {
        for (const jwk2 of candidates)
          try {
            yield await importWithAlgCache(cached, jwk2, entry);
          } catch {
          }
      }, error;
    }
    return importWithAlgCache(cached, jwk, entry);
  }, "jwks", {
    value: /* @__PURE__ */ __name(() => structuredClone(snapshot), "value")
  });
}
__name(createLocalJWKSet, "createLocalJWKSet");

// src/platform/cache/edgeCache.ts
var EDGE_CACHE_ORIGIN = "https://cache.flipverse.internal";
function getDefaultCache() {
  try {
    const store = globalThis.caches;
    return store?.default ?? null;
  } catch {
    return null;
  }
}
__name(getDefaultCache, "getDefaultCache");
function buildEdgeCacheKey(namespace, key) {
  const safeNs = encodeURIComponent(namespace);
  const safeKey = encodeURIComponent(key);
  return new Request(`${EDGE_CACHE_ORIGIN}/${safeNs}/${safeKey}`, { method: "GET" });
}
__name(buildEdgeCacheKey, "buildEdgeCacheKey");
async function readEdgeCacheJson(namespace, key) {
  const cache2 = getDefaultCache();
  if (!cache2) return null;
  try {
    const res = await cache2.match(buildEdgeCacheKey(namespace, key));
    if (!res) return null;
    return await res.json();
  } catch {
    return null;
  }
}
__name(readEdgeCacheJson, "readEdgeCacheJson");
async function writeEdgeCacheJson(namespace, key, value, maxAgeSeconds = 30, swrSeconds = maxAgeSeconds * 2) {
  const cache2 = getDefaultCache();
  if (!cache2) return;
  try {
    const res = new Response(JSON.stringify(value), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${maxAgeSeconds}, stale-while-revalidate=${swrSeconds}`
      }
    });
    await cache2.put(buildEdgeCacheKey(namespace, key), res);
  } catch {
    return;
  }
}
__name(writeEdgeCacheJson, "writeEdgeCacheJson");
async function deleteEdgeCacheKey(namespace, key) {
  const cache2 = getDefaultCache();
  if (!cache2) return;
  try {
    await cache2.delete(buildEdgeCacheKey(namespace, key));
  } catch {
    return;
  }
}
__name(deleteEdgeCacheKey, "deleteEdgeCacheKey");

// src/platform/clerk/verifier.ts
var JWKS_TTL_MS = 15 * 60 * 1e3;
var JWKS_STALE_MS = 4 * 60 * 1e3;
var JWKS_MISS_COOLDOWN_MS = 30 * 1e3;
function decodeBase64UrlJson(segment) {
  try {
    const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - padded.length % 4) % 4;
    const decoded = atob(padded + "=".repeat(padLen));
    const parsed = JSON.parse(decoded);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}
__name(decodeBase64UrlJson, "decodeBase64UrlJson");
function extractBearerOrSessionToken(headers) {
  const auth = headers.get("authorization") ?? "";
  if (auth.startsWith("Bearer ")) {
    const tok = auth.slice("Bearer ".length).trim();
    if (tok) return tok;
  }
  const cookieHeader = headers.get("cookie") ?? "";
  if (cookieHeader) {
    const pairs = cookieHeader.split(";");
    for (const pair of pairs) {
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      if (name === "__session") {
        const val = pair.slice(eq + 1).trim();
        if (val) return decodeURIComponent(val);
      }
    }
  }
  return "";
}
__name(extractBearerOrSessionToken, "extractBearerOrSessionToken");
function requireAuthIdentity(identity) {
  if (!identity || !identity.clerkUserId) {
    throw unauthorized();
  }
  return identity;
}
__name(requireAuthIdentity, "requireAuthIdentity");
var ClerkJwtVerifier = class {
  static {
    __name(this, "ClerkJwtVerifier");
  }
  issuerUrl;
  jwksUrl;
  authorizedParties;
  cache = /* @__PURE__ */ new Map();
  inFlight = /* @__PURE__ */ new Map();
  lastMissRefreshAt = /* @__PURE__ */ new Map();
  constructor(cfg) {
    this.issuerUrl = (cfg.clerkIssuerUrl ?? "").trim().replace(/\/+$/, "");
    this.jwksUrl = (cfg.clerkJwksUrl ?? "").trim();
    this.authorizedParties = new Set(
      (cfg.clerkAuthorizedParties ?? []).map((p) => p.trim().replace(/\/+$/, "")).filter((p) => p.length > 0)
    );
  }
  peekToken(token) {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const hdr = decodeBase64UrlJson(parts[0]);
    const pld = decodeBase64UrlJson(parts[1]);
    const kid = typeof hdr?.kid === "string" ? hdr.kid : "";
    const iss = typeof pld?.iss === "string" ? pld.iss.replace(/\/+$/, "") : "";
    if (!kid) return null;
    return { kid, iss };
  }
  async refreshJwks(url, prevETag) {
    const existing = this.inFlight.get(url);
    if (existing) return existing;
    const promise = (async () => {
      const headers = {};
      if (prevETag) headers["If-None-Match"] = prevETag;
      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(5e3)
      });
      if (res.status === 304) {
        const cur = this.cache.get(url);
        if (cur) {
          cur.fetchedAt = Date.now();
          this.cache.set(url, cur);
          return cur.keySet;
        }
      }
      if (!res.ok) {
        throw new Error(`jwks endpoint returned status ${res.status}`);
      }
      const keySet = await res.json();
      this.cache.set(url, {
        keySet,
        etag: res.headers.get("etag"),
        fetchedAt: Date.now()
      });
      await writeEdgeCacheJson("jwks", url, keySet, 900, 300);
      return keySet;
    })();
    this.inFlight.set(url, promise);
    try {
      return await promise;
    } finally {
      this.inFlight.delete(url);
    }
  }
  async resolveKeySet(url, kid) {
    const entry = this.cache.get(url);
    if (entry) {
      const age = Date.now() - entry.fetchedAt;
      const hasKid = entry.keySet.keys?.some((k) => k.kid === kid);
      if (age < JWKS_TTL_MS && hasKid) {
        if (age >= JWKS_STALE_MS) {
          void this.refreshJwks(url, entry.etag).catch(() => void 0);
        }
        return entry.keySet;
      }
    }
    const edgeCached = await readEdgeCacheJson("jwks", url);
    if (edgeCached && edgeCached.keys?.some((k) => k.kid === kid)) {
      this.cache.set(url, {
        keySet: edgeCached,
        etag: null,
        fetchedAt: Date.now()
      });
      return edgeCached;
    }
    if (entry) {
      const hasKid = entry.keySet.keys?.some((k) => k.kid === kid);
      const lastMiss = this.lastMissRefreshAt.get(url) ?? 0;
      if (!hasKid && Date.now() - lastMiss < JWKS_MISS_COOLDOWN_MS) {
        return entry.keySet;
      }
      if (!hasKid) {
        this.lastMissRefreshAt.set(url, Date.now());
      }
    }
    return this.refreshJwks(url, entry?.etag ?? null);
  }
  setCachedKeySetForTest(url, keySet) {
    this.cache.set(url, { keySet, etag: null, fetchedAt: Date.now() });
  }
  async verifyTokenDetailed(token) {
    if (!token) return { ok: false, reason: "missing" };
    const peek = this.peekToken(token);
    if (!peek) return { ok: false, reason: "invalid" };
    if (this.issuerUrl && peek.iss !== this.issuerUrl) {
      return { ok: false, reason: "invalid" };
    }
    const targetJwksUrl = this.jwksUrl || (this.issuerUrl && peek.iss === this.issuerUrl ? `${peek.iss}/.well-known/jwks.json` : "");
    if (!targetJwksUrl) return { ok: false, reason: "invalid" };
    let keySet;
    try {
      keySet = await this.resolveKeySet(targetJwksUrl, peek.kid);
    } catch {
      return { ok: false, reason: "invalid" };
    }
    try {
      const localJwks = createLocalJWKSet(keySet);
      const { payload } = await jwtVerify(token, localJwks, {
        algorithms: ["RS256"],
        clockTolerance: 30,
        issuer: this.issuerUrl || void 0
      });
      if (typeof payload.sub !== "string" || !payload.sub.trim()) {
        return { ok: false, reason: "invalid" };
      }
      if (payload.sts === "revoked" || payload.sts === "ended") {
        return { ok: false, reason: "revoked" };
      }
      if (this.authorizedParties.size > 0) {
        if (typeof payload.azp !== "string" || !payload.azp.trim()) {
          return { ok: false, reason: "invalid" };
        }
        const normalizedAzp = payload.azp.trim().replace(/\/+$/, "");
        if (!this.authorizedParties.has(normalizedAzp)) {
          return { ok: false, reason: "invalid" };
        }
      }
      return {
        ok: true,
        identity: {
          clerkUserId: payload.sub,
          sessionId: typeof payload.sid === "string" ? payload.sid : "",
          orgId: typeof payload.org_id === "string" ? payload.org_id : "",
          orgRole: typeof payload.org_role === "string" ? payload.org_role : "",
          email: typeof payload.email === "string" ? payload.email : "",
          emailVerified: Boolean(payload.email_verified),
          name: typeof payload.name === "string" && payload.name ? payload.name : typeof payload.full_name === "string" ? payload.full_name : ""
        }
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : "";
      const name = err instanceof Error ? err.name : "";
      if (name === "JWTExpired" || msg.includes("expired")) {
        return { ok: false, reason: "expired" };
      }
      return { ok: false, reason: "invalid" };
    }
  }
  async verifyToken(token) {
    const res = await this.verifyTokenDetailed(token);
    return res.ok && res.identity ? res.identity : null;
  }
  static failureCode(reason) {
    if (reason === "expired") return ErrorCodes.AuthTokenExpired;
    if (reason === "revoked") return ErrorCodes.AuthSessionRevoked;
    return ErrorCodes.AuthInvalidSignature;
  }
};

// src/domain/user.ts
var Plans = {
  Free: "free",
  Standard: "standard",
  Enterprise: "enterprise"
};
var FREE_DAILY_SHARE_LIMIT = 10;
var STANDARD_DAILY_SHARE_LIMIT = 200;
var Roles = {
  Viewer: "viewer",
  Editor: "editor",
  Admin: "admin"
};

// src/domain/workspace.ts
var WorkspaceTypes = {
  Personal: "personal",
  Enterprise: "enterprise"
};
var SubscriptionStatuses = {
  Free: "free",
  Active: "active",
  Trialing: "trialing",
  PastDue: "past_due",
  Canceled: "canceled",
  Unpaid: "unpaid"
};
var Permissions = {
  ResourceRead: "resource:read",
  ResourceWrite: "resource:write",
  ResourceShare: "resource:share",
  BillingManage: "billing:manage",
  MembersInvite: "members:invite",
  MembersManage: "members:manage",
  AdminTransfer: "admin:transfer",
  AuditRead: "audit:read"
};
function isWorkspaceFrozen(ws) {
  return ws.type === WorkspaceTypes.Enterprise && (ws.subscriptionStatus === SubscriptionStatuses.Canceled || ws.subscriptionStatus === SubscriptionStatuses.Unpaid);
}
__name(isWorkspaceFrozen, "isWorkspaceFrozen");

// src/platform/clerk/client.ts
var ClerkApiClient = class {
  static {
    __name(this, "ClerkApiClient");
  }
  secretKey;
  baseUrl = "https://api.clerk.com/v1";
  constructor(secretKey) {
    this.secretKey = secretKey.trim();
  }
  authHeaders() {
    return {
      Authorization: `Bearer ${this.secretKey}`,
      Accept: "application/json"
    };
  }
  async fetchUserProfile(clerkUserId) {
    if (!clerkUserId) throw badRequest("clerkUserId is required");
    if (!this.secretKey) return null;
    const res = await fetch(`${this.baseUrl}/users/${encodeURIComponent(clerkUserId)}`, {
      headers: this.authHeaders(),
      signal: AbortSignal.timeout(5e3)
    });
    if (!res.ok) return null;
    const u = await res.json();
    const primary = u.email_addresses?.find((ea) => ea.id && ea.id === u.primary_email_address_id) ?? u.email_addresses?.[0];
    const email = (primary?.email_address ?? "").trim().toLowerCase();
    const first = (u.first_name ?? "").trim();
    const last = (u.last_name ?? "").trim();
    const name = `${first} ${last}`.trim() || (u.username ?? "").trim();
    return {
      id: u.id,
      email,
      name,
      imageUrl: (u.image_url ?? "").trim(),
      emailVerified: primary?.verification?.status === "verified",
      updatedAtMs: typeof u.updated_at === "number" ? u.updated_at : Date.now()
    };
  }
  async fetchOAuthAccessToken(clerkUserId, provider, requiredScopes = []) {
    if (!clerkUserId || !provider) {
      throw badRequest("clerkUserId and provider are required");
    }
    const res = await fetch(
      `${this.baseUrl}/users/${encodeURIComponent(clerkUserId)}/oauth_access_tokens/${encodeURIComponent(provider)}`,
      {
        headers: this.authHeaders(),
        signal: AbortSignal.timeout(5e3)
      }
    );
    if (!res.ok) {
      throw forbidden(
        ErrorCodes.OAuthReconnect,
        `OAuth connection for ${provider} must be reconnected.`
      );
    }
    const list = await res.json();
    const first = Array.isArray(list) ? list[0] : void 0;
    if (!first || !first.token) {
      throw forbidden(
        ErrorCodes.OAuthReconnect,
        `No active ${provider} OAuth token found. Please reconnect your account.`
      );
    }
    const scopes = Array.isArray(first.scopes) ? first.scopes.map((s) => s.trim()) : [];
    const scopeSet = new Set(scopes);
    for (const reqScope of requiredScopes) {
      if (!scopeSet.has(reqScope)) {
        throw forbidden(
          ErrorCodes.OAuthReconnect,
          `Missing required ${provider} OAuth scope "${reqScope}". Please reconnect.`
        );
      }
    }
    return {
      provider: first.provider || provider,
      token: first.token,
      scopes
    };
  }
  async revokeUserSessions(clerkUserId) {
    if (!clerkUserId || !this.secretKey) return 0;
    const listRes = await fetch(
      `${this.baseUrl}/sessions?user_id=${encodeURIComponent(clerkUserId)}&status=active`,
      {
        headers: this.authHeaders(),
        signal: AbortSignal.timeout(5e3)
      }
    );
    if (!listRes.ok) return 0;
    const sessions = await listRes.json();
    if (!Array.isArray(sessions) || sessions.length === 0) return 0;
    let revoked = 0;
    await Promise.all(
      sessions.map((s) => s.id).filter((id) => Boolean(id)).map(async (sid) => {
        const res = await fetch(`${this.baseUrl}/sessions/${encodeURIComponent(sid)}/revoke`, {
          method: "POST",
          headers: this.authHeaders(),
          signal: AbortSignal.timeout(5e3)
        });
        if (res.ok) revoked += 1;
      })
    );
    return revoked;
  }
};

// src/platform/logger/logger.ts
function createStageRecorder() {
  const stages = /* @__PURE__ */ new Map();
  return {
    record(name, durationMs) {
      if (!name) return;
      stages.set(name, Math.round(durationMs));
    },
    toAttrs() {
      const out = {};
      const keys = Array.from(stages.keys()).sort();
      for (const k of keys) {
        out[`stage_${k}_ms`] = stages.get(k) ?? 0;
      }
      return out;
    }
  };
}
__name(createStageRecorder, "createStageRecorder");
var SENSITIVE_KEYS = /* @__PURE__ */ new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-razorpay-signature",
  "svix-signature",
  "passcode",
  "password",
  "secret",
  "token"
]);
function redactFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = "[REDACTED]";
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = redactFields(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}
__name(redactFields, "redactFields");
function logStructured(level, msg, fields = {}) {
  const entry = JSON.stringify({
    level,
    msg,
    ts: (/* @__PURE__ */ new Date()).toISOString(),
    ...redactFields(fields)
  });
  if (level === "error") {
    console.error(entry);
  } else if (level === "warn") {
    console.warn(entry);
  } else {
    console.log(entry);
  }
}
__name(logStructured, "logStructured");
function formatRequestErrorSummary(code, message2) {
  const trimmed = message2.length > 80 ? `${message2.slice(0, 77)}...` : message2;
  return code ? `${code}:${JSON.stringify(trimmed)}` : JSON.stringify(trimmed);
}
__name(formatRequestErrorSummary, "formatRequestErrorSummary");

// src/platform/postgres/errorMap.ts
function mapPostgresError(err, notFoundMsg = "Resource not found.") {
  if (!err) return internalError("Database operation failed.");
  if (err instanceof AppError) return err;
  const pgErr = err;
  if (pgErr.code) {
    logStructured("warn", "postgres_error", {
      pg_code: pgErr.code,
      pg_message: (pgErr.message ?? "").slice(0, 200),
      pg_detail: (pgErr.detail ?? "").slice(0, 200)
    });
  }
  if (pgErr.name === "AbortError" || pgErr.name === "TimeoutError") {
    return new AppError({
      status: 504,
      code: ErrorCodes.UpstreamTimeout,
      message: "Database operation timed out. Please retry.",
      cause: err
    });
  }
  switch (pgErr.code) {
    case "23505":
      return conflict(ErrorCodes.Conflict, "A record with that unique value already exists.");
    case "23503":
      return badRequest("Referenced record does not exist.");
    case "22P02":
      return badRequest("Invalid identifier format.");
    case "40001":
      return staleVersion("Concurrent update conflict; please retry.", 0);
    case "57014":
      return new AppError({
        status: 504,
        code: ErrorCodes.UpstreamTimeout,
        message: "Database query timed out.",
        cause: err
      });
    case "53300":
    case "08006":
    case "08001":
      return serviceUnavailable("Database temporarily unavailable.", err);
    case "P0002":
      return notFound(notFoundMsg);
    default:
      return internalError("Database operation failed.", err);
  }
}
__name(mapPostgresError, "mapPostgresError");

// src/platform/postgres/tx.ts
async function withTx(sql, fn, identity) {
  try {
    return await sql.begin(async (tx) => {
      if (identity?.clerkUserId) {
        await tx`SELECT set_config('app.current_user_id', ${identity.clerkUserId}, true)`;
      }
      return await fn(tx);
    });
  } catch (err) {
    throw mapPostgresError(err);
  }
}
__name(withTx, "withTx");
async function withWorkspaceTx(sql, scope, fn) {
  try {
    return await sql.begin(async (tx) => {
      if (scope.userId) {
        await tx`SELECT set_config('app.current_user_id', ${scope.userId}, true)`;
      }
      if (scope.workspaceId) {
        await tx`SELECT set_config('app.current_workspace_id', ${scope.workspaceId}, true)`;
      }
      return await fn(tx);
    });
  } catch (err) {
    throw mapPostgresError(err);
  }
}
__name(withWorkspaceTx, "withWorkspaceTx");
function toPgTextArray(values2) {
  if (!values2 || values2.length === 0) return "{}";
  const escaped = values2.map((v) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
  return `{${escaped.join(",")}}`;
}
__name(toPgTextArray, "toPgTextArray");
function toPgUuidArray(values2) {
  if (!values2 || values2.length === 0) return "{}";
  return `{${values2.join(",")}}`;
}
__name(toPgUuidArray, "toPgUuidArray");
function toPgIntArray(values2) {
  if (!values2 || values2.length === 0) return "{}";
  const safe = values2.map((v) => Math.trunc(v)).filter((v) => Number.isFinite(v));
  return `{${safe.join(",")}}`;
}
__name(toPgIntArray, "toPgIntArray");

// src/domain/sharing.ts
var ShareResourceTypes = {
  Ebook: "ebook",
  Chapter: "chapter",
  Collection: "collection"
};
function isValidShareResourceType(value) {
  return value === ShareResourceTypes.Ebook || value === ShareResourceTypes.Chapter || value === ShareResourceTypes.Collection;
}
__name(isValidShareResourceType, "isValidShareResourceType");
var ShareAccessModes = {
  Public: "public",
  Passcode: "passcode",
  OrgOnly: "org_only",
  InviteOnly: "invite_only"
};
function isValidShareAccessMode(value) {
  return value === ShareAccessModes.Public || value === ShareAccessModes.Passcode || value === ShareAccessModes.OrgOnly || value === ShareAccessModes.InviteOnly;
}
__name(isValidShareAccessMode, "isValidShareAccessMode");

// src/util/crypto.ts
import { scryptSync } from "node:crypto";
var textEncoder = new TextEncoder();
var PASSCODE_PBKDF2_ITERATIONS = 1e5;
var UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function bytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}
__name(bytesToHex, "bytesToHex");
function hexToBytes(hex) {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}
__name(hexToBytes, "hexToBytes");
function bytesToBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(bytesToBase64Url, "bytesToBase64Url");
function newUUIDv4() {
  return crypto.randomUUID();
}
__name(newUUIDv4, "newUUIDv4");
function randomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}
__name(randomHex, "randomHex");
async function sha256Hex(input) {
  const data = typeof input === "string" ? textEncoder.encode(input) : input;
  const buf = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return bytesToHex(buf);
}
__name(sha256Hex, "sha256Hex");
async function generateTokenPair() {
  const raw2 = randomHex(32);
  const hash2 = await sha256Hex(raw2);
  return { raw: raw2, hash: hash2 };
}
__name(generateTokenPair, "generateTokenPair");
function constantTimeEqualBytes(a, b2) {
  if (a.length !== b2.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b2[i];
  }
  return diff === 0;
}
__name(constantTimeEqualBytes, "constantTimeEqualBytes");
function constantTimeEqual(a, b2) {
  return constantTimeEqualBytes(textEncoder.encode(a), textEncoder.encode(b2));
}
__name(constantTimeEqual, "constantTimeEqual");
async function hmacSignBase64Url(message2, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig2 = new Uint8Array(await crypto.subtle.sign("HMAC", key, textEncoder.encode(message2)));
  return bytesToBase64Url(sig2);
}
__name(hmacSignBase64Url, "hmacSignBase64Url");
async function hmacSignHex(message2, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig2 = new Uint8Array(await crypto.subtle.sign("HMAC", key, textEncoder.encode(message2)));
  return bytesToHex(sig2);
}
__name(hmacSignHex, "hmacSignHex");
function maskEmail(email) {
  const trimmed = email.trim();
  const at = trimmed.indexOf("@");
  if (at <= 0) return "***";
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  if (local.length <= 2) return `${local[0]}***@${domain}`;
  return `${local.slice(0, 2)}***${local[local.length - 1]}@${domain}`;
}
__name(maskEmail, "maskEmail");
function isUUID(value) {
  return UUID_REGEX.test(value);
}
__name(isUUID, "isUUID");
async function derivePBKDF2SHA256(passcode, salt, iterations, byteLength) {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(passcode),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    keyMaterial,
    byteLength * 8
  );
  return new Uint8Array(derived);
}
__name(derivePBKDF2SHA256, "derivePBKDF2SHA256");
async function hashPasscode(passcode) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const dk = await derivePBKDF2SHA256(passcode, salt, PASSCODE_PBKDF2_ITERATIONS, 32);
  return `pbkdf2$${PASSCODE_PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(dk)}`;
}
__name(hashPasscode, "hashPasscode");
function verifyScryptLegacy(passcode, stored) {
  const parts = stored.split("$");
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const expected = hexToBytes(hexHash);
  if (!expected || expected.length === 0) return false;
  try {
    const actual = new Uint8Array(scryptSync(passcode, salt, expected.length));
    return constantTimeEqualBytes(actual, expected);
  } catch {
    return false;
  }
}
__name(verifyScryptLegacy, "verifyScryptLegacy");
async function verifyPasscode(passcode, stored) {
  if (!stored) return false;
  if (stored.startsWith("pbkdf2$")) {
    const parts = stored.split("$");
    if (parts.length !== 4) return false;
    const iter = Number.parseInt(parts[1], 10);
    if (!Number.isFinite(iter) || iter < 1e3 || iter > 1e6) return false;
    const salt = hexToBytes(parts[2]);
    const expected = hexToBytes(parts[3]);
    if (!salt || salt.length < 8 || !expected || expected.length === 0) return false;
    const actual = await derivePBKDF2SHA256(passcode, salt, iter, expected.length);
    return constantTimeEqualBytes(actual, expected);
  }
  if (stored.startsWith("scrypt$")) {
    return verifyScryptLegacy(passcode, stored);
  }
  const digest = await sha256Hex(passcode);
  return constantTimeEqual(digest, stored);
}
__name(verifyPasscode, "verifyPasscode");
function isDisallowedIPv4(parts) {
  const [a, b2] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b2 === 254) return true;
  if (a === 172 && b2 >= 16 && b2 <= 31) return true;
  if (a === 192 && b2 === 168) return true;
  if (a === 100 && b2 >= 64 && b2 <= 127) return true;
  if (a >= 224) return true;
  return false;
}
__name(isDisallowedIPv4, "isDisallowedIPv4");
function isDisallowedHost(rawHost) {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const octets = host.split(".").map((n) => Number.parseInt(n, 10));
    if (octets.some((n) => n < 0 || n > 255)) return true;
    return isDisallowedIPv4(octets);
  }
  if (host === "::" || host === "::1") return true;
  if (host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("ff")) {
    return true;
  }
  if (host.startsWith("::ffff:")) {
    const mapped = host.slice("::ffff:".length);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(mapped)) {
      const octets = mapped.split(".").map((n) => Number.parseInt(n, 10));
      if (octets.some((n) => n < 0 || n > 255)) return true;
      return isDisallowedIPv4(octets);
    }
  }
  return false;
}
__name(isDisallowedHost, "isDisallowedHost");
function normalizeOrigin(raw2) {
  const trimmed = raw2.trim().replace(/\/+$/, "");
  if (!trimmed || /[;\s]/.test(trimmed)) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:" || !parsed.host || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname && parsed.pathname !== "/") {
    return null;
  }
  return `${parsed.protocol}//${parsed.host}`.toLowerCase();
}
__name(normalizeOrigin, "normalizeOrigin");
function validateOutboundUrl(rawUrl, requireHttps) {
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("invalid URL");
  }
  if (!parsed.host) throw new Error("invalid URL");
  if (requireHttps && parsed.protocol !== "https:") {
    throw new Error("URL must use https");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("URL must use http or https");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URL must not contain credentials");
  }
  if (isDisallowedHost(parsed.hostname)) {
    throw new Error("private or loopback host is not allowed");
  }
}
__name(validateOutboundUrl, "validateOutboundUrl");
function getClientIp(headers, isProduction = false) {
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  if (isProduction) return "unknown";
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return "unknown";
}
__name(getClientIp, "getClientIp");

// src/repository/sharingRepo.ts
function toIso(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso, "toIso");
function mapShareLink(row) {
  return {
    id: row.id,
    token: row.token,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    organizationId: row.organization_id,
    label: row.label,
    accessMode: row.access_mode,
    hasPasscode: row.has_passcode !== void 0 ? Boolean(row.has_passcode) : Boolean(row.passcode_hash),
    allowDownload: Boolean(row.allow_download),
    allowPrint: Boolean(row.allow_print),
    allowEmbed: Boolean(row.allow_embed),
    allowedEmbedOrigins: Array.isArray(row.allowed_embed_origins) ? row.allowed_embed_origins : [],
    includeSubfolders: Boolean(row.include_subfolders),
    chapterStartPage: row.chapter_start_page,
    chapterEndPage: row.chapter_end_page,
    allowedEmails: Array.isArray(row.allowed_emails) ? row.allowed_emails : [],
    expiresAt: row.expires_at ? toIso(row.expires_at) : null,
    maxViews: row.max_views,
    viewCount: Number(row.view_count ?? 0),
    lastAccessedAt: row.last_accessed_at ? toIso(row.last_accessed_at) : null,
    revokedAt: row.revoked_at ? toIso(row.revoked_at) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}
__name(mapShareLink, "mapShareLink");
function normalizeEmailList(emails) {
  if (!emails || emails.length === 0) return [];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const raw2 of emails) {
    const clean = raw2.trim().toLowerCase();
    if (!clean || !clean.includes("@") || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}
__name(normalizeEmailList, "normalizeEmailList");
function normalizeOriginList(origins) {
  if (!origins || origins.length === 0) return [];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const raw2 of origins) {
    const norm = normalizeOrigin(raw2);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}
__name(normalizeOriginList, "normalizeOriginList");
function buildShareQuotaInfo(plan, usedToday) {
  const now = /* @__PURE__ */ new Date();
  const nextUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  );
  let dailyLimit = null;
  if (plan === Plans.Standard) dailyLimit = STANDARD_DAILY_SHARE_LIMIT;
  else if (plan === Plans.Free) dailyLimit = 0;
  return {
    usedToday,
    dailyLimit,
    resetsAtUtc: nextUtc.toISOString()
  };
}
__name(buildShareQuotaInfo, "buildShareQuotaInfo");
var SharingRepo = class {
  static {
    __name(this, "SharingRepo");
  }
  async resolvePlanAndRole(db, userId, orgId) {
    try {
      if (orgId) {
        if (!isUUID(orgId)) throw badRequest("Invalid organization ID.");
        const rows2 = await db`
          SELECT COALESCE(p.plan_tier, 'free') AS plan_tier,
                 COALESCE(p.is_suspended, false) AS is_suspended,
                 wm.role AS member_role,
                 wm.status AS member_status
          FROM public.profiles p
          LEFT JOIN public.workspace_members wm
            ON wm.workspace_id = ${orgId}::uuid AND wm.user_id = p.id
          WHERE p.id = ${userId}
          LIMIT 1
        `;
        const row = rows2[0];
        if (!row || !row.member_role) {
          throw forbidden(
            ErrorCodes.ForbiddenWorkspace,
            "You are not a member of this organization."
          );
        }
        if (row.member_status !== "active") {
          throw forbidden(
            ErrorCodes.MemberSuspended,
            "Your organization membership is suspended."
          );
        }
        return {
          plan: row.plan_tier,
          role: row.member_role,
          isSuspended: Boolean(row.is_suspended)
        };
      }
      const rows = await db`
        SELECT COALESCE(plan_tier, 'free') AS plan_tier,
               COALESCE(role, 'viewer') AS role,
               COALESCE(is_suspended, false) AS is_suspended
        FROM public.profiles
        WHERE id = ${userId}
        LIMIT 1
      `;
      if (!rows[0]) {
        return { plan: Plans.Free, role: Roles.Viewer, isSuspended: false };
      }
      return {
        plan: rows[0].plan_tier,
        role: rows[0].role,
        isSuspended: Boolean(rows[0].is_suspended)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async sharesUsedToday(db, userId) {
    try {
      const rows = await db`
        SELECT COALESCE(share_count, 0)::int AS cnt
        FROM public.share_daily_quotas
        WHERE user_id = ${userId} AND utc_date = (NOW() AT TIME ZONE 'UTC')::DATE
        LIMIT 1
      `;
      return Number(rows[0]?.cnt ?? 0);
    } catch {
      return 0;
    }
  }
  async verifyResourceOwnership(db, userId, orgId, resourceType, resourceId) {
    if (!isUUID(resourceId)) throw badRequest("Invalid resource ID.");
    if (resourceType === ShareResourceTypes.Collection) {
      const rows2 = await db`
        SELECT id::text AS id
        FROM public.collections
        WHERE id = ${resourceId}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
        LIMIT 1
      `;
      if (!rows2[0]) throw notFound("Folder not found.");
      return {};
    }
    const rows = await db`
      SELECT id::text AS id, COALESCE(user_id, '') AS user_id,
             COALESCE(publish_status, 'draft') AS publish_status,
             COALESCE(visibility, 'private') AS visibility
      FROM public.flipbooks
      WHERE id = ${resourceId}::uuid AND deleted_at IS NULL
      LIMIT 1
    `;
    const row = rows[0];
    if (!row || row.user_id !== userId && !orgId) {
      throw notFound("Flipbook not found.");
    }
    return { publishStatus: row.publish_status, visibility: row.visibility };
  }
  async listForResourceWithQuota(db, userId, orgId, resourceType, resourceId) {
    try {
      const [usedToday, planInfo, rows] = await Promise.all([
        this.sharesUsedToday(db, userId),
        this.resolvePlanAndRole(db, userId, orgId).catch(() => ({
          plan: Plans.Free,
          role: Roles.Viewer,
          isSuspended: false
        })),
        db`
          SELECT id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
                 label, access_mode, (passcode_hash IS NOT NULL AND passcode_hash <> '') AS has_passcode,
                 allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
                 COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
                 include_subfolders, chapter_start_page, chapter_end_page,
                 COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
                 expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
          FROM public.share_links
          WHERE revoked_at IS NULL
            AND (${resourceType} = '' OR resource_type = ${resourceType})
            AND (${resourceId} = '' OR resource_id = ${resourceId})
            AND (
              created_by = ${userId}
              OR (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid AND EXISTS (
                SELECT 1 FROM public.workspace_members m
                WHERE m.workspace_id = NULLIF(${orgId}, '')::uuid AND m.user_id = ${userId} AND m.status = 'active'
              ))
            )
          ORDER BY created_at DESC
        `
      ]);
      return {
        shareLinks: rows.map(mapShareLink),
        shareQuota: buildShareQuotaInfo(planInfo.plan, usedToday)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async create(tx, input) {
    if (!isValidShareResourceType(input.resourceType)) {
      throw validationError("Invalid resourceType.");
    }
    const accessMode = input.accessMode || ShareAccessModes.Public;
    if (!isValidShareAccessMode(accessMode)) {
      throw validationError("Invalid accessMode.");
    }
    if (accessMode === ShareAccessModes.Passcode && input.passcode.length < 6) {
      throw validationError("Passcode must be at least 6 characters.", [
        { field: "passcode", code: "OUT_OF_RANGE", message: "minimum length is 6" }
      ]);
    }
    if (input.passcode && input.passcode.length < 6) {
      throw validationError("Passcode must be at least 6 characters.", [
        { field: "passcode", code: "OUT_OF_RANGE", message: "minimum length is 6" }
      ]);
    }
    if (input.resourceType === ShareResourceTypes.Chapter) {
      if (!input.chapterStartPage || !input.chapterEndPage || input.chapterStartPage < 1 || input.chapterEndPage < input.chapterStartPage) {
        throw validationError(
          "Valid chapterStartPage and chapterEndPage are required for chapter shares."
        );
      }
    }
    const { plan, role, isSuspended } = await this.resolvePlanAndRole(tx, input.userId, input.orgId);
    if (isSuspended) throw forbidden(ErrorCodes.AccountSuspended, "Account is suspended.");
    if (role === Roles.Viewer) {
      throw forbidden(ErrorCodes.Forbidden, "Viewers do not have permission to share.");
    }
    if (plan === Plans.Free && accessMode === ShareAccessModes.InviteOnly) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        "Invite-only sharing requires Standard or Enterprise plan."
      );
    }
    if (accessMode === ShareAccessModes.OrgOnly && plan !== Plans.Enterprise) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        "Organization-only sharing requires an Enterprise plan."
      );
    }
    const allowedEmails = normalizeEmailList(input.allowedEmails);
    const allowedEmbedOrigins = normalizeOriginList(input.allowedEmbedOrigins);
    if (plan === Plans.Free && allowedEmbedOrigins.length > 3) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        "Free plan allows up to 3 embed origins. Upgrade to Standard or Enterprise for unlimited origins."
      );
    }
    const ownership = await this.verifyResourceOwnership(
      tx,
      input.userId,
      input.orgId,
      input.resourceType,
      input.resourceId
    );
    if ((input.resourceType === ShareResourceTypes.Ebook || input.resourceType === ShareResourceTypes.Chapter) && (ownership.publishStatus === "draft" || ownership.visibility === "private")) {
      throw validationError("Publish this ebook before creating an external share link.");
    }
    const dailyLimit = plan === Plans.Free ? FREE_DAILY_SHARE_LIMIT : plan === Plans.Standard ? STANDARD_DAILY_SHARE_LIMIT : 0;
    const quotaMeta = buildShareQuotaInfo(plan, dailyLimit);
    if (dailyLimit > 0) {
      const qRows = await tx`
        INSERT INTO public.share_daily_quotas (user_id, utc_date, share_count)
        VALUES (${input.userId}, (NOW() AT TIME ZONE 'UTC')::DATE, 1)
        ON CONFLICT (user_id, utc_date) DO UPDATE
        SET share_count = public.share_daily_quotas.share_count + 1
        WHERE public.share_daily_quotas.share_count < ${dailyLimit}
        RETURNING share_count
      `;
      if (!qRows[0]) {
        throw forbidden(
          ErrorCodes.QuotaExceeded,
          `Daily share limit (${dailyLimit}/day) reached on ${plan} plan.`
        ).withMeta("limit", dailyLimit).withMeta("usedToday", dailyLimit).withMeta("resetsAtUtc", quotaMeta.resetsAtUtc);
      }
    }
    const passHash = input.passcode ? await hashPasscode(input.passcode) : "";
    const token = `shr_${randomHex(12)}`;
    const label = input.label.trim() || "Shared Link";
    const flipbookId = input.resourceType === ShareResourceTypes.Ebook || input.resourceType === ShareResourceTypes.Chapter ? input.resourceId : null;
    try {
      const inserted = await tx`
        INSERT INTO public.share_links (
          flipbook_id, resource_type, resource_id, created_by, organization_id, workspace_id,
          token, label, access_mode, passcode_hash, allow_download, allow_print,
          allow_embed, allowed_embed_origins, include_subfolders, chapter_start_page,
          chapter_end_page, allowed_emails, expires_at, max_views
        ) VALUES (
          ${flipbookId}::uuid, ${input.resourceType}, ${input.resourceId}, ${input.userId},
          NULLIF(${input.orgId}, '')::uuid,
          COALESCE(
            NULLIF(${input.orgId}, '')::uuid,
            (SELECT workspace_id FROM public.flipbooks WHERE id = ${flipbookId}::uuid LIMIT 1),
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${input.userId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${token}, ${label}, ${accessMode},
          NULLIF(${passHash}, ''), ${input.allowDownload}, ${input.allowPrint},
          ${input.allowEmbed}, ${toPgTextArray(allowedEmbedOrigins)}::text[], ${input.includeSubfolders},
          ${input.chapterStartPage ?? null}, ${input.chapterEndPage ?? null},
          ${toPgTextArray(allowedEmails)}::text[], ${input.expiresAt ?? null}::timestamptz,
          ${input.maxViews ?? null}
        )
        RETURNING id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
                  label, access_mode, (passcode_hash IS NOT NULL AND passcode_hash <> '') AS has_passcode,
                  allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
                  COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
                  include_subfolders, chapter_start_page, chapter_end_page,
                  COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
                  expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
      `;
      const created = mapShareLink(inserted[0]);
      if (allowedEmails.length > 0) {
        await tx`
          INSERT INTO public.share_link_invites (share_link_id, email)
          SELECT ${created.id}::uuid, unnest(${toPgTextArray(allowedEmails)}::text[])
          ON CONFLICT (share_link_id, email) DO NOTHING
        `;
      }
      return created;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getOwnedLink(db, userId, orgId, linkId) {
    if (!isUUID(linkId)) throw badRequest("Invalid share link ID.");
    const rows = await db`
      SELECT id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
             label, access_mode, COALESCE(passcode_hash, '') AS passcode_hash,
             allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
             COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
             include_subfolders, chapter_start_page, chapter_end_page,
             COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
             expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
      FROM public.share_links
      WHERE id = ${linkId}::uuid AND revoked_at IS NULL AND (
        created_by = ${userId}
        OR (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid AND EXISTS (
          SELECT 1 FROM public.workspace_members m
          WHERE m.workspace_id = NULLIF(${orgId}, '')::uuid AND m.user_id = ${userId} AND m.status = 'active'
        ))
      )
      LIMIT 1
    `;
    if (!rows[0]) throw notFound("Share link not found.");
    return rows[0];
  }
  async update(tx, userId, orgId, linkId, patch) {
    const existing = await this.getOwnedLink(tx, userId, orgId, linkId);
    const { plan, role, isSuspended } = await this.resolvePlanAndRole(tx, userId, orgId);
    if (isSuspended) throw forbidden(ErrorCodes.AccountSuspended, "Account is suspended.");
    if (role === Roles.Viewer) {
      throw forbidden(ErrorCodes.Forbidden, "Viewers do not have permission to edit share links.");
    }
    const label = patch.label !== void 0 ? patch.label.trim() || existing.label : existing.label;
    const accessMode = patch.accessMode ?? existing.access_mode;
    if (!isValidShareAccessMode(accessMode)) throw validationError("Invalid accessMode.");
    if (accessMode === ShareAccessModes.OrgOnly && plan !== Plans.Enterprise) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        "Organization-only sharing requires an Enterprise plan."
      );
    }
    let passHash = existing.passcode_hash ?? "";
    if (patch.passcode !== void 0) {
      if (patch.passcode === "") {
        passHash = "";
      } else {
        if (patch.passcode.length < 6) {
          throw validationError("Passcode must be at least 6 characters.");
        }
        passHash = await hashPasscode(patch.passcode);
      }
    }
    const allowedEmails = patch.hasAllowedEmails ? normalizeEmailList(patch.allowedEmails) : Array.isArray(existing.allowed_emails) ? existing.allowed_emails : [];
    const allowedEmbedOrigins = patch.hasAllowedEmbedOrigins ? normalizeOriginList(patch.allowedEmbedOrigins) : Array.isArray(existing.allowed_embed_origins) ? existing.allowed_embed_origins : [];
    if (patch.hasAllowedEmbedOrigins && allowedEmbedOrigins.length > 0 && plan !== Plans.Enterprise) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        "Allowed embed domain locking requires an Enterprise plan."
      );
    }
    const allowDownload = patch.allowDownload ?? Boolean(existing.allow_download);
    const allowPrint = patch.allowPrint ?? Boolean(existing.allow_print);
    const allowEmbed = patch.allowEmbed ?? Boolean(existing.allow_embed);
    const includeSubfolders = patch.includeSubfolders ?? Boolean(existing.include_subfolders);
    const expiresAt = patch.clearExpiresAt ? null : patch.expiresAt !== void 0 ? patch.expiresAt : existing.expires_at ? toIso(existing.expires_at) : null;
    const maxViews = patch.clearMaxViews ? null : patch.maxViews !== void 0 ? patch.maxViews : existing.max_views;
    try {
      const updatedRows = await tx`
        UPDATE public.share_links
        SET label = ${label}, access_mode = ${accessMode}, passcode_hash = NULLIF(${passHash}, ''),
            allow_download = ${allowDownload}, allow_print = ${allowPrint}, allow_embed = ${allowEmbed},
            allowed_embed_origins = ${toPgTextArray(allowedEmbedOrigins)}::text[],
            allowed_emails = ${toPgTextArray(allowedEmails)}::text[],
            include_subfolders = ${includeSubfolders},
            expires_at = ${expiresAt}::timestamptz,
            max_views = ${maxViews},
            updated_at = now()
        WHERE id = ${linkId}::uuid
        RETURNING id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
                  label, access_mode, (passcode_hash IS NOT NULL AND passcode_hash <> '') AS has_passcode,
                  allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
                  COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
                  include_subfolders, chapter_start_page, chapter_end_page,
                  COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
                  expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
      `;
      if (patch.hasAllowedEmails) {
        await tx`DELETE FROM public.share_link_invites WHERE share_link_id = ${linkId}::uuid`;
        if (allowedEmails.length > 0) {
          await tx`
            INSERT INTO public.share_link_invites (share_link_id, email)
            SELECT ${linkId}::uuid, unnest(${toPgTextArray(allowedEmails)}::text[])
            ON CONFLICT (share_link_id, email) DO NOTHING
          `;
        }
      }
      return { shareLink: mapShareLink(updatedRows[0]), oldToken: existing.token };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async revoke(tx, userId, orgId, linkId) {
    const existing = await this.getOwnedLink(tx, userId, orgId, linkId);
    try {
      await tx`
        UPDATE public.share_links
        SET revoked_at = now(), updated_at = now()
        WHERE id = ${linkId}::uuid
      `;
      return existing.token;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async rotate(tx, userId, orgId, linkId) {
    const existing = await this.getOwnedLink(tx, userId, orgId, linkId);
    const newToken = `shr_${randomHex(12)}`;
    try {
      const rows = await tx`
        UPDATE public.share_links
        SET token = ${newToken}, updated_at = now()
        WHERE id = ${linkId}::uuid
        RETURNING id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
                  label, access_mode, (passcode_hash IS NOT NULL AND passcode_hash <> '') AS has_passcode,
                  allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
                  COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
                  include_subfolders, chapter_start_page, chapter_end_page,
                  COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
                  expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
      `;
      return { shareLink: mapShareLink(rows[0]), oldToken: existing.token };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async addInvite(tx, userId, orgId, linkId, email) {
    const clean = email.trim().toLowerCase();
    if (!clean || !clean.includes("@")) {
      throw validationError("Valid email address is required.");
    }
    const existing = await this.getOwnedLink(tx, userId, orgId, linkId);
    const next = [...existing.allowed_emails ?? [], clean];
    return this.update(tx, userId, orgId, linkId, {
      allowedEmails: next,
      hasAllowedEmails: true
    });
  }
  async removeInvite(tx, userId, orgId, linkId, email) {
    const clean = email.trim().toLowerCase();
    const existing = await this.getOwnedLink(tx, userId, orgId, linkId);
    const filtered = (existing.allowed_emails ?? []).filter(
      (entry) => entry.trim().toLowerCase() !== clean
    );
    return this.update(tx, userId, orgId, linkId, {
      allowedEmails: filtered,
      hasAllowedEmails: true
    });
  }
  async unlock(db, token, passcode) {
    try {
      const rows = await db`
        SELECT id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
               label, access_mode, COALESCE(passcode_hash, '') AS passcode_hash,
               allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
               COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
               include_subfolders, chapter_start_page, chapter_end_page,
               COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
               expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
        FROM public.share_links
        WHERE token = ${token} AND revoked_at IS NULL
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) throw notFound("Share link not found.");
      const hash2 = row.passcode_hash ?? "";
      if (!hash2 || !await verifyPasscode(passcode, hash2)) {
        throw new AppError({
          status: 401,
          code: ErrorCodes.InvalidPasscode,
          message: "Incorrect passcode."
        });
      }
      return mapShareLink(row);
    } catch (err) {
      throw mapPostgresError(err, "Share link not found.");
    }
  }
  async resolve(db, params) {
    try {
      const rows = await db`
        SELECT id::text AS id, token, resource_type, resource_id, organization_id::text AS organization_id,
               label, access_mode, COALESCE(passcode_hash, '') AS passcode_hash,
               allow_download, allow_print, COALESCE(allow_embed, false) AS allow_embed,
               COALESCE(allowed_embed_origins, '{}'::text[]) AS allowed_embed_origins,
               include_subfolders, chapter_start_page, chapter_end_page,
               COALESCE(allowed_emails, '{}'::text[]) AS allowed_emails,
               expires_at, max_views, view_count, last_accessed_at, revoked_at, created_at, updated_at
        FROM public.share_links
        WHERE token = ${params.token}
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) throw notFound("Share link not found.");
      const link = mapShareLink(row);
      if (link.revokedAt) {
        throw new AppError({
          status: 410,
          code: ErrorCodes.NotFound,
          message: "Share link has been revoked."
        });
      }
      if (link.expiresAt && Date.now() > new Date(link.expiresAt).getTime()) {
        throw new AppError({
          status: 410,
          code: ErrorCodes.NotFound,
          message: "Share link has expired."
        });
      }
      if (link.maxViews !== null && link.maxViews !== void 0 && link.viewCount >= link.maxViews) {
        throw new AppError({
          status: 410,
          code: ErrorCodes.NotFound,
          message: "Share link view limit reached."
        });
      }
      if (link.accessMode === ShareAccessModes.OrgOnly) {
        if (!params.callerUserId) {
          throw new AppError({
            status: 401,
            code: ErrorCodes.Unauthorized,
            message: "Sign in with an organization account to view this link."
          });
        }
        if (!link.organizationId) {
          throw forbidden(
            ErrorCodes.ForbiddenWorkspace,
            "You are not an active member of this organization."
          );
        }
        const memberRows = await db`
          SELECT EXISTS(
            SELECT 1 FROM public.workspace_members
            WHERE workspace_id = ${link.organizationId}::uuid
              AND user_id = ${params.callerUserId}
              AND status = 'active'
          ) AS ok
        `;
        if (!memberRows[0]?.ok) {
          throw forbidden(
            ErrorCodes.ForbiddenWorkspace,
            "You are not an active member of this organization."
          );
        }
      }
      if (link.accessMode === ShareAccessModes.InviteOnly) {
        if (!params.callerEmail) {
          throw new AppError({
            status: 401,
            code: ErrorCodes.Unauthorized,
            message: "Sign in with an invited email to view this link."
          });
        }
        const callerNorm = params.callerEmail.trim().toLowerCase();
        const allowed = (link.allowedEmails ?? []).some((e) => e.trim().toLowerCase() === callerNorm);
        if (!allowed) {
          throw forbidden(
            ErrorCodes.Forbidden,
            "Your email is not on the invite list for this link."
          );
        }
      }
      if (link.hasPasscode && !params.passcodeVerified) {
        return {
          resourceType: link.resourceType,
          requiresPasscode: true,
          shareLink: link
        };
      }
      if (params.incrementViews !== false) {
        const viewRows = await db`
          UPDATE public.share_links
          SET view_count = view_count + 1, last_accessed_at = now()
          WHERE id = ${link.id}::uuid AND (max_views IS NULL OR view_count < max_views)
          RETURNING view_count
        `;
        if (!viewRows[0]) {
          throw new AppError({
            status: 410,
            code: ErrorCodes.NotFound,
            message: "Share link view limit reached."
          });
        }
        link.viewCount = Number(viewRows[0].view_count);
      }
      if (link.resourceType === ShareResourceTypes.Collection) {
        const { collection, books } = await this.resolveCollectionBooks(
          db,
          link.resourceId,
          link.includeSubfolders,
          link.allowDownload,
          link.allowPrint
        );
        return {
          resourceType: link.resourceType,
          requiresPasscode: false,
          shareLink: link,
          collection,
          books
        };
      }
      const flipbookRows = await db`
        SELECT id::text AS id, COALESCE(slug, '') AS slug, title,
               COALESCE(subtitle, '') AS subtitle, COALESCE(description, '') AS description,
               storage_path, thumbnail_url, manifest_url,
               COALESCE(pages, '[]'::jsonb) AS pages,
               COALESCE(settings, '{}'::jsonb) AS settings,
               COALESCE(style_config, '{}'::jsonb) AS style_config,
               COALESCE(visibility, 'private') AS visibility,
               COALESCE(publish_status, 'draft') AS publish_status,
               COALESCE(password_protected, false) AS password_protected,
               COALESCE(views_count, views, 0) AS views_count,
               COALESCE(version, 1) AS version,
               COALESCE(size_bytes, 0) AS size_bytes,
               created_at, updated_at
        FROM public.flipbooks
        WHERE id = ${link.resourceId}::uuid AND deleted_at IS NULL
        LIMIT 1
      `;
      const fbRow = flipbookRows[0];
      if (!fbRow || fbRow.publish_status === "draft" || fbRow.visibility === "private") {
        throw notFound("Shared ebook is unavailable.");
      }
      let pages = Array.isArray(fbRow.pages) ? fbRow.pages : [];
      if (link.resourceType === ShareResourceTypes.Chapter && link.chapterStartPage && link.chapterEndPage) {
        const startIdx = Math.max(0, link.chapterStartPage - 1);
        const endIdx = Math.min(pages.length, link.chapterEndPage);
        pages = startIdx < endIdx ? pages.slice(startIdx, endIdx) : [];
      }
      const flipbook = {
        id: String(fbRow.id),
        slug: String(fbRow.slug ?? ""),
        title: String(fbRow.title ?? ""),
        subtitle: String(fbRow.subtitle ?? ""),
        description: String(fbRow.description ?? ""),
        storagePath: fbRow.storage_path ?? null,
        thumbnailUrl: fbRow.thumbnail_url ?? null,
        manifestUrl: fbRow.manifest_url ?? null,
        pages,
        settings: fbRow.settings ?? {},
        styleConfig: fbRow.style_config ?? {},
        visibility: String(fbRow.visibility ?? "public"),
        publishStatus: String(fbRow.publish_status ?? "published"),
        passwordProtected: Boolean(fbRow.password_protected),
        allowDownload: link.allowDownload,
        allowPrint: link.allowPrint,
        allowAiAssistant: true,
        sizeBytes: Number(fbRow.size_bytes ?? 0),
        views: Number(fbRow.views_count ?? 0),
        viewsCount: Number(fbRow.views_count ?? 0),
        version: Number(fbRow.version ?? 1),
        createdAt: toIso(fbRow.created_at),
        updatedAt: toIso(fbRow.updated_at)
      };
      return {
        resourceType: link.resourceType,
        requiresPasscode: false,
        shareLink: link,
        flipbook
      };
    } catch (err) {
      throw mapPostgresError(err, "Share link not found.");
    }
  }
  async resolveCollectionBooks(db, colId, includeSubfolders, allowDownload, allowPrint) {
    const colRows = await db`
      SELECT id::text AS id, name, color
      FROM public.collections
      WHERE id = ${colId}::uuid
      LIMIT 1
    `;
    if (!colRows[0]) throw notFound("Shared folder not found.");
    const bookRows = await db`
      WITH RECURSIVE folder_scope AS (
        SELECT id, 1 AS depth FROM public.collections WHERE id = ${colId}::uuid
        UNION ALL
        SELECT c.id, fs.depth + 1
        FROM public.collections c
        JOIN folder_scope fs ON c.parent_id = fs.id
        WHERE ${includeSubfolders}::boolean = true AND fs.depth < 3
      )
      SELECT f.id::text AS id, COALESCE(f.slug,'') AS slug, f.title,
             COALESCE(f.subtitle,'') AS subtitle, COALESCE(f.description,'') AS description,
             f.thumbnail_url, f.manifest_url,
             COALESCE(f.visibility,'public') AS visibility,
             COALESCE(f.publish_status,'published') AS publish_status,
             COALESCE(f.views_count, f.views, 0) AS views_count,
             f.created_at, f.updated_at
      FROM public.flipbooks f
      JOIN folder_scope fs ON f.collection_id = fs.id
      WHERE f.deleted_at IS NULL
        AND COALESCE(f.publish_status, 'published') <> 'draft'
        AND COALESCE(f.visibility, 'public') <> 'private'
      ORDER BY f.created_at DESC
    `;
    const books = bookRows.map((row) => ({
      id: String(row.id),
      slug: String(row.slug ?? ""),
      title: String(row.title ?? ""),
      subtitle: String(row.subtitle ?? ""),
      description: String(row.description ?? ""),
      thumbnailUrl: row.thumbnail_url ?? null,
      manifestUrl: row.manifest_url ?? null,
      pages: [],
      settings: {},
      visibility: String(row.visibility ?? "public"),
      publishStatus: String(row.publish_status ?? "published"),
      passwordProtected: false,
      allowDownload,
      allowPrint,
      allowAiAssistant: true,
      sizeBytes: 0,
      views: Number(row.views_count ?? 0),
      viewsCount: Number(row.views_count ?? 0),
      version: 1,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at)
    }));
    return {
      collection: {
        id: colRows[0].id,
        name: colRows[0].name,
        color: colRows[0].color,
        bookCount: books.length,
        depth: 1,
        createdAt: "",
        updatedAt: ""
      },
      books
    };
  }
  async listGrants(db, flipbookId) {
    if (!isUUID(flipbookId)) throw badRequest("Invalid flipbook ID.");
    try {
      const rows = await db`
        SELECT id::text AS id, flipbook_id::text AS flipbook_id, granted_by, email, role, created_at
        FROM public.access_grants
        WHERE flipbook_id = ${flipbookId}::uuid
        ORDER BY created_at DESC
      `;
      return rows.map((r) => ({
        id: r.id,
        flipbookId: r.flipbook_id,
        grantedBy: r.granted_by,
        email: r.email,
        role: r.role,
        createdAt: toIso(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async addGrant(db, flipbookId, grantedBy, email, role = "viewer") {
    if (!isUUID(flipbookId)) throw badRequest("Invalid flipbook ID.");
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      throw validationError("Valid email address is required.");
    }
    const id = newUUIDv4();
    try {
      const rows = await db`
        INSERT INTO public.access_grants (id, flipbook_id, workspace_id, granted_by, email, role)
        VALUES (
          ${id}::uuid, ${flipbookId}::uuid,
          (SELECT workspace_id FROM public.flipbooks WHERE id = ${flipbookId}::uuid LIMIT 1),
          ${grantedBy}, ${cleanEmail}, ${role || "viewer"}
        )
        RETURNING created_at
      `;
      return {
        id,
        flipbookId,
        grantedBy,
        email: cleanEmail,
        role: role || "viewer",
        createdAt: rows[0] ? toIso(rows[0].created_at) : (/* @__PURE__ */ new Date()).toISOString()
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async deleteGrant(db, flipbookId, grantId) {
    if (!isUUID(flipbookId) || !isUUID(grantId)) {
      throw badRequest("Invalid identifier format.");
    }
    try {
      await db`
        DELETE FROM public.access_grants
        WHERE id = ${grantId}::uuid AND flipbook_id = ${flipbookId}::uuid
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
};

// src/repository/userRepo.ts
function toIso2(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso2, "toIso");
function mapUserRow(row) {
  return {
    id: row.id,
    email: row.email ?? "",
    name: row.full_name ?? "",
    role: row.role,
    plan: row.plan_tier,
    isSuspended: Boolean(row.is_suspended),
    ebooksGeneratedCount: Number(row.ebooks_generated_count ?? 0),
    billingStatus: row.billing_status ?? "free",
    createdAt: toIso2(row.created_at),
    updatedAt: toIso2(row.updated_at)
  };
}
__name(mapUserRow, "mapUserRow");
var UserRepo = class {
  static {
    __name(this, "UserRepo");
  }
  async getById(db, userId) {
    try {
      const rows = await db`
        SELECT id, COALESCE(email, '') AS email, COALESCE(full_name, '') AS full_name,
               role, plan_tier, is_suspended, ebooks_generated_count, billing_status,
               created_at, updated_at
        FROM public.profiles
        WHERE id = ${userId} AND deleted_at IS NULL
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) throw notFound("User not found.");
      return mapUserRow(row);
    } catch (err) {
      throw mapPostgresError(err, "User not found.");
    }
  }
  async upsertClerkIdentity(db, params) {
    const normEmail = params.email.trim().toLowerCase();
    const normName = params.name.trim();
    const normAvatar = (params.avatarUrl ?? "").trim();
    const emailVerified = Boolean(params.emailVerified);
    const updatedIso = params.clerkUpdatedAt.toISOString();
    try {
      const res = await db`
        INSERT INTO public.profiles (id, email, full_name, avatar_url, email_verified, clerk_updated_at, last_synced_at, updated_at)
        VALUES (${params.userId}, NULLIF(${normEmail}, ''), NULLIF(${normName}, ''), NULLIF(${normAvatar}, ''), ${emailVerified}, ${updatedIso}::timestamptz, now(), ${updatedIso}::timestamptz)
        ON CONFLICT (id) DO UPDATE SET
          email = COALESCE(NULLIF(EXCLUDED.email, ''), public.profiles.email),
          full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
          avatar_url = COALESCE(NULLIF(EXCLUDED.avatar_url, ''), public.profiles.avatar_url),
          email_verified = public.profiles.email_verified OR EXCLUDED.email_verified,
          clerk_updated_at = EXCLUDED.clerk_updated_at,
          last_synced_at = now(),
          updated_at = EXCLUDED.updated_at
        WHERE public.profiles.deleted_at IS NULL
          AND (public.profiles.clerk_updated_at IS NULL OR public.profiles.clerk_updated_at <= EXCLUDED.clerk_updated_at)
      `;
      return res.count > 0;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async softDeleteUser(db, userId) {
    try {
      await db`
        UPDATE public.profiles
        SET deleted_at = now(), is_suspended = true, last_synced_at = now(), updated_at = now()
        WHERE id = ${userId} AND deleted_at IS NULL
      `;
      await db`
        UPDATE public.workspace_members
        SET status = 'suspended'
        WHERE user_id = ${userId} AND status = 'active'
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async suspendUser(db, userId) {
    try {
      await db`
        UPDATE public.profiles
        SET is_suspended = true, updated_at = now()
        WHERE id = ${userId} AND deleted_at IS NULL
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getUsageStats(db, userId) {
    try {
      const rows = await db`
        SELECT COUNT(*)::int AS cnt, COALESCE(SUM(size_bytes), 0)::bigint AS total_bytes
        FROM public.flipbooks
        WHERE user_id = ${userId} AND deleted_at IS NULL
      `;
      return {
        count: Number(rows[0]?.cnt ?? 0),
        totalBytes: Number(rows[0]?.total_bytes ?? 0)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async collectOwnedR2Keys(db, userId) {
    try {
      const rows = await db`
        SELECT DISTINCT key FROM (
          SELECT r2_pdf_key AS key FROM public.flipbooks WHERE user_id = ${userId} AND r2_pdf_key IS NOT NULL AND r2_pdf_key <> ''
          UNION ALL
          SELECT r2_cover_key AS key FROM public.flipbooks WHERE user_id = ${userId} AND r2_cover_key IS NOT NULL AND r2_cover_key <> ''
          UNION ALL
          SELECT m.r2_key AS key FROM public.media_objects m
          JOIN public.workspaces w ON w.id = m.workspace_id
          WHERE w.owner_user_id = ${userId} AND w.type = 'personal' AND m.r2_key IS NOT NULL AND m.r2_key <> ''
        ) keys
      `;
      return rows.map((r) => r.key).filter((k) => Boolean(k));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async deleteAccountCascade(db, userId) {
    try {
      await db`UPDATE public.audit_logs SET actor_user_id = '[deleted]' WHERE actor_user_id = ${userId}`;
      await db`DELETE FROM public.privacy_exports WHERE user_id = ${userId}`;
      await db`DELETE FROM public.flipbooks WHERE user_id = ${userId}`;
      await db`DELETE FROM public.media_objects WHERE workspace_id IN (SELECT id FROM public.workspaces WHERE owner_user_id = ${userId} AND type = 'personal')`;
      await db`DELETE FROM public.workspace_members WHERE user_id = ${userId}`;
      await db`DELETE FROM public.workspaces WHERE owner_user_id = ${userId} AND type = 'personal'`;
      await db`DELETE FROM public.profiles WHERE id = ${userId}`;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
};

// src/util/slug.ts
function slugify(input, fallback) {
  const normalized = input.trim().toLowerCase();
  let out = "";
  let prevDash = false;
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    const isAlnum = code >= 97 && code <= 122 || code >= 48 && code <= 57;
    if (isAlnum) {
      out += normalized[i];
      prevDash = false;
    } else if (!prevDash && out.length > 0) {
      out += "-";
      prevDash = true;
    }
  }
  const trimmed = out.replace(/^-+|-+$/g, "") || fallback;
  return `${trimmed}-${randomHex(3)}`;
}
__name(slugify, "slugify");

// src/repository/workspaceRepo.ts
function toIso3(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso3, "toIso");
function mapWorkspace(row) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    type: row.type,
    plan: row.plan,
    ownerUserId: row.owner_user_id,
    seatLimit: Number(row.seat_limit ?? 1),
    subscriptionStatus: row.subscription_status,
    billingCustomerId: row.billing_customer_id || void 0,
    billingSubscriptionId: row.billing_subscription_id || void 0,
    currentPeriodEnd: row.current_period_end ? toIso3(row.current_period_end) : null,
    createdAt: toIso3(row.created_at),
    updatedAt: toIso3(row.updated_at)
  };
}
__name(mapWorkspace, "mapWorkspace");
function mapMember(row) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    userId: row.user_id,
    email: row.email ?? "",
    role: row.role,
    status: row.status,
    joinedAt: toIso3(row.joined_at),
    invitedBy: row.invited_by || void 0
  };
}
__name(mapMember, "mapMember");
function mapInvitation(row) {
  const expiresAt = toIso3(row.expires_at);
  let status = row.status;
  if (status === "pending" && Date.now() > new Date(expiresAt).getTime()) {
    status = "expired";
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    email: row.email,
    role: row.role,
    status,
    invitedBy: row.invited_by,
    expiresAt,
    acceptedAt: row.accepted_at ? toIso3(row.accepted_at) : null,
    acceptedByUserId: row.accepted_by_user_id ?? null,
    createdAt: toIso3(row.created_at)
  };
}
__name(mapInvitation, "mapInvitation");
var WorkspaceRepo = class {
  static {
    __name(this, "WorkspaceRepo");
  }
  async ensurePersonal(db, userId, email, name) {
    try {
      const existing = await db`
        SELECT id::text AS id, name, slug, type, plan, owner_user_id, seat_limit,
               subscription_status, COALESCE(billing_customer_id,'') AS billing_customer_id,
               COALESCE(billing_subscription_id,'') AS billing_subscription_id,
               current_period_end, created_at, updated_at
        FROM public.workspaces
        WHERE owner_user_id = ${userId} AND type = 'personal' AND deleted_at IS NULL
        LIMIT 1
      `;
      if (existing[0]) {
        const ws = mapWorkspace(existing[0]);
        const member = await this.getMember(db, ws.id, userId);
        return { workspace: ws, member };
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const wsId = newUUIDv4();
      const wsName = name.trim() || "Personal Workspace";
      const wsSlug = slugify(`personal-${userId}`, "personal");
      await db`
        INSERT INTO public.workspaces (
          id, name, slug, type, plan, owner_user_id, seat_limit, subscription_status, created_at, updated_at
        )
        VALUES (${wsId}::uuid, ${wsName}, ${wsSlug}, 'personal', 'free', ${userId}, 1, 'free', ${now}::timestamptz, ${now}::timestamptz)
        ON CONFLICT DO NOTHING
      `;
      const memberId = newUUIDv4();
      const normEmail = email.trim().toLowerCase();
      await db`
        INSERT INTO public.workspace_members (id, workspace_id, user_id, email, role, status, joined_at)
        VALUES (${memberId}::uuid, ${wsId}::uuid, ${userId}, ${normEmail}, 'admin', 'active', ${now}::timestamptz)
        ON CONFLICT (workspace_id, user_id) DO NOTHING
      `;
      return {
        workspace: {
          id: wsId,
          name: wsName,
          slug: wsSlug,
          type: WorkspaceTypes.Personal,
          plan: "free",
          ownerUserId: userId,
          seatLimit: 1,
          subscriptionStatus: "free",
          createdAt: now,
          updatedAt: now
        },
        member: {
          id: memberId,
          workspaceId: wsId,
          userId,
          email: normEmail,
          role: Roles.Admin,
          status: "active",
          joinedAt: now
        }
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getWorkspaceAndMember(db, workspaceId, userId, forUpdate = false) {
    if (!isUUID(workspaceId)) {
      throw badRequest("Invalid workspace ID.");
    }
    try {
      const wsRows = forUpdate ? await db`
            SELECT id::text AS id, name, slug, type, plan, owner_user_id, seat_limit,
                   subscription_status, COALESCE(billing_customer_id,'') AS billing_customer_id,
                   COALESCE(billing_subscription_id,'') AS billing_subscription_id,
                   current_period_end, created_at, updated_at
            FROM public.workspaces
            WHERE id = ${workspaceId}::uuid AND deleted_at IS NULL
            FOR UPDATE
          ` : await db`
            SELECT id::text AS id, name, slug, type, plan, owner_user_id, seat_limit,
                   subscription_status, COALESCE(billing_customer_id,'') AS billing_customer_id,
                   COALESCE(billing_subscription_id,'') AS billing_subscription_id,
                   current_period_end, created_at, updated_at
            FROM public.workspaces
            WHERE id = ${workspaceId}::uuid AND deleted_at IS NULL
          `;
      const row = wsRows[0];
      if (!row) throw notFound("Workspace not found.");
      const workspace = mapWorkspace(row);
      const member = await this.getMember(db, workspaceId, userId).catch(() => {
        throw notFound("Workspace not found.");
      });
      return { workspace, member };
    } catch (err) {
      throw mapPostgresError(err, "Workspace not found.");
    }
  }
  async getWorkspaceById(db, workspaceId) {
    if (!isUUID(workspaceId)) throw badRequest("Invalid workspace ID.");
    try {
      const rows = await db`
        SELECT id::text AS id, name, slug, type, plan, owner_user_id, seat_limit,
               subscription_status, COALESCE(billing_customer_id,'') AS billing_customer_id,
               COALESCE(billing_subscription_id,'') AS billing_subscription_id,
               current_period_end, created_at, updated_at
        FROM public.workspaces
        WHERE id = ${workspaceId}::uuid AND deleted_at IS NULL
        LIMIT 1
      `;
      if (!rows[0]) throw notFound("Workspace not found.");
      return mapWorkspace(rows[0]);
    } catch (err) {
      throw mapPostgresError(err, "Workspace not found.");
    }
  }
  async getMember(db, workspaceId, userId) {
    try {
      const rows = await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, user_id,
               COALESCE(email,'') AS email, role, status, joined_at,
               COALESCE(invited_by,'') AS invited_by
        FROM public.workspace_members
        WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${userId}
        LIMIT 1
      `;
      if (!rows[0]) throw notFound("Member not found.");
      return mapMember(rows[0]);
    } catch (err) {
      throw mapPostgresError(err, "Member not found.");
    }
  }
  async listForUser(db, userId) {
    try {
      const rows = await db`
        SELECT w.id::text AS id, w.name, w.slug, w.type, w.plan, w.owner_user_id,
               w.seat_limit, w.subscription_status,
               COALESCE(w.billing_customer_id,'') AS billing_customer_id,
               COALESCE(w.billing_subscription_id,'') AS billing_subscription_id,
               w.current_period_end, w.created_at, w.updated_at,
               wm.role AS member_role,
               (SELECT count(*)::int FROM public.workspace_members m2 WHERE m2.workspace_id = w.id AND m2.status = 'active') AS active_seats,
               (SELECT count(*)::int FROM public.organization_invitations oi WHERE oi.workspace_id = w.id AND oi.status = 'pending' AND oi.expires_at > now()) AS pending_invites
        FROM public.workspaces w
        JOIN public.workspace_members wm ON wm.workspace_id = w.id
        WHERE wm.user_id = ${userId} AND wm.status = 'active' AND w.deleted_at IS NULL
        ORDER BY w.created_at ASC
      `;
      return rows.map((row) => ({
        workspace: mapWorkspace(row),
        role: row.member_role,
        activeSeats: Number(row.active_seats ?? 0),
        pendingInvites: Number(row.pending_invites ?? 0)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async seatUsage(db, workspaceId) {
    try {
      const rows = await db`
        SELECT
          (SELECT count(*)::int FROM public.workspace_members WHERE workspace_id = ${workspaceId}::uuid AND status = 'active') AS active,
          (SELECT count(*)::int FROM public.organization_invitations WHERE workspace_id = ${workspaceId}::uuid AND status = 'pending' AND expires_at > now()) AS pending
      `;
      return {
        active: Number(rows[0]?.active ?? 0),
        pending: Number(rows[0]?.pending ?? 0)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async saveWorkspace(db, ws, initialAdmin) {
    try {
      await db`
        INSERT INTO public.workspaces (
          id, name, slug, type, plan, owner_user_id, seat_limit,
          subscription_status, billing_customer_id, billing_subscription_id,
          created_at, updated_at
        )
        VALUES (
          ${ws.id}::uuid, ${ws.name}, ${ws.slug}, ${ws.type}, ${ws.plan},
          ${ws.ownerUserId}, ${ws.seatLimit}, ${ws.subscriptionStatus},
          ${ws.billingCustomerId ?? ""}, ${ws.billingSubscriptionId ?? ""},
          ${ws.createdAt}::timestamptz, ${ws.updatedAt}::timestamptz
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          plan = EXCLUDED.plan,
          owner_user_id = EXCLUDED.owner_user_id,
          seat_limit = EXCLUDED.seat_limit,
          subscription_status = EXCLUDED.subscription_status,
          updated_at = EXCLUDED.updated_at
      `;
      if (initialAdmin) {
        await db`
          INSERT INTO public.workspace_members (id, workspace_id, user_id, email, role, status, joined_at)
          VALUES (
            ${initialAdmin.id}::uuid, ${initialAdmin.workspaceId}::uuid,
            ${initialAdmin.userId}, ${initialAdmin.email},
            ${initialAdmin.role}, ${initialAdmin.status}, ${initialAdmin.joinedAt}::timestamptz
          )
          ON CONFLICT (workspace_id, user_id) DO NOTHING
        `;
      }
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listMembers(db, workspaceId) {
    try {
      const rows = await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, user_id,
               COALESCE(email,'') AS email, role, status, joined_at,
               COALESCE(invited_by,'') AS invited_by
        FROM public.workspace_members
        WHERE workspace_id = ${workspaceId}::uuid
        ORDER BY joined_at ASC
      `;
      return rows.map(mapMember);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async updateMemberRole(db, workspaceId, memberOrUserId, newRole) {
    try {
      const rows = await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, user_id,
               COALESCE(email,'') AS email, role, status, joined_at,
               COALESCE(invited_by,'') AS invited_by
        FROM public.workspace_members
        WHERE workspace_id = ${workspaceId}::uuid AND (id::text = ${memberOrUserId} OR user_id = ${memberOrUserId})
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) throw notFound("Member not found.");
      if (row.role === Roles.Admin) {
        throw conflict(
          ErrorCodes.AdminTransferReq,
          "Cannot demote the sole organization admin. Use transfer-admin first."
        );
      }
      await db`
        UPDATE public.workspace_members
        SET role = ${newRole}
        WHERE id = ${row.id}::uuid AND workspace_id = ${workspaceId}::uuid
      `;
      return mapMember({ ...row, role: newRole });
    } catch (err) {
      throw mapPostgresError(err, "Member not found.");
    }
  }
  async removeMember(db, workspaceId, memberOrUserId) {
    try {
      const rows = await db`
        SELECT id::text AS id, user_id, role
        FROM public.workspace_members
        WHERE workspace_id = ${workspaceId}::uuid AND (id::text = ${memberOrUserId} OR user_id = ${memberOrUserId})
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) throw notFound("Member not found.");
      if (row.role === Roles.Admin) {
        throw conflict(
          ErrorCodes.AdminTransferReq,
          "Sole organization admin must transfer ownership before leaving or removal."
        );
      }
      await db`
        DELETE FROM public.workspace_members
        WHERE id = ${row.id}::uuid AND workspace_id = ${workspaceId}::uuid
      `;
      return row.user_id;
    } catch (err) {
      throw mapPostgresError(err, "Member not found.");
    }
  }
  async transferAdmin(db, workspaceId, currentAdminId, targetUserId) {
    try {
      await db`
        UPDATE public.workspace_members
        SET role = 'editor'
        WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${currentAdminId} AND role = 'admin'
      `;
      const promoted = await db`
        UPDATE public.workspace_members
        SET role = 'admin'
        WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${targetUserId} AND status = 'active'
      `;
      if (promoted.count === 0) {
        throw notFound("Target active member not found in organization.");
      }
      await db`
        UPDATE public.workspaces
        SET owner_user_id = ${targetUserId}, updated_at = now()
        WHERE id = ${workspaceId}::uuid
      `;
      return await this.getWorkspaceById(db, workspaceId);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async createInvitation(db, inv) {
    try {
      const memberCheck = await db`
        SELECT EXISTS (
          SELECT 1 FROM public.workspace_members
          WHERE workspace_id = ${inv.workspaceId}::uuid AND lower(email) = lower(${inv.email}) AND status = 'active'
        ) AS exists
      `;
      if (memberCheck[0]?.exists) {
        throw conflict(
          ErrorCodes.AlreadyMember,
          "User is already an active member of this organization."
        );
      }
      const pendingCheck = await db`
        SELECT EXISTS (
          SELECT 1 FROM public.organization_invitations
          WHERE workspace_id = ${inv.workspaceId}::uuid AND lower(email) = lower(${inv.email})
            AND status = 'pending' AND expires_at > now()
        ) AS exists
      `;
      if (pendingCheck[0]?.exists) {
        throw conflict(
          ErrorCodes.InvitePending,
          "A pending invitation already exists for this email."
        );
      }
      await db`
        INSERT INTO public.organization_invitations (
          id, workspace_id, email, role, token_hash, status, invited_by, expires_at, created_at
        )
        VALUES (
          ${inv.id}::uuid, ${inv.workspaceId}::uuid, ${inv.email}, ${inv.role},
          ${inv.tokenHash}, ${inv.status}, ${inv.invitedBy},
          ${inv.expiresAt}::timestamptz, ${inv.createdAt}::timestamptz
        )
      `;
      return {
        id: inv.id,
        workspaceId: inv.workspaceId,
        email: inv.email,
        role: inv.role,
        status: inv.status,
        invitedBy: inv.invitedBy,
        expiresAt: inv.expiresAt,
        createdAt: inv.createdAt
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listInvitations(db, workspaceId) {
    try {
      const rows = await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, email, role,
               token_hash, status, invited_by, expires_at, accepted_at,
               accepted_by_user_id, created_at
        FROM public.organization_invitations
        WHERE workspace_id = ${workspaceId}::uuid
        ORDER BY created_at DESC
      `;
      return rows.map(mapInvitation);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getInvitationById(db, workspaceId, inviteId) {
    if (!isUUID(inviteId)) throw badRequest("Invalid invitation ID.");
    try {
      const rows = await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, email, role,
               token_hash, status, invited_by, expires_at, accepted_at,
               accepted_by_user_id, created_at
        FROM public.organization_invitations
        WHERE id = ${inviteId}::uuid AND workspace_id = ${workspaceId}::uuid
        LIMIT 1
      `;
      if (!rows[0]) throw notFound("Invitation not found.");
      return mapInvitation(rows[0]);
    } catch (err) {
      throw mapPostgresError(err, "Invitation not found.");
    }
  }
  async getInvitationByTokenHash(db, tokenHash) {
    try {
      const rows = await db`
        SELECT oi.id::text AS id, oi.workspace_id::text AS workspace_id, oi.email, oi.role,
               oi.token_hash, oi.status, oi.invited_by, oi.expires_at, oi.accepted_at,
               oi.accepted_by_user_id, oi.created_at, w.name AS org_name
        FROM public.organization_invitations oi
        JOIN public.workspaces w ON w.id = oi.workspace_id
        WHERE oi.token_hash = ${tokenHash}
        LIMIT 1
      `;
      if (!rows[0]) {
        throw new AppError({
          status: 404,
          code: ErrorCodes.InvalidToken,
          message: "Invalid invitation link."
        });
      }
      return {
        invitation: mapInvitation(rows[0]),
        organizationName: rows[0].org_name || "Enterprise Organization"
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async rotateInvitationToken(db, workspaceId, inviteId, newHash, newExpiresAt) {
    const inv = await this.getInvitationById(db, workspaceId, inviteId);
    if (inv.status === "accepted") {
      throw conflict(ErrorCodes.Conflict, "Invitation already accepted.");
    }
    try {
      await db`
        UPDATE public.organization_invitations
        SET token_hash = ${newHash}, status = 'pending', expires_at = ${newExpiresAt}::timestamptz
        WHERE id = ${inviteId}::uuid AND workspace_id = ${workspaceId}::uuid
      `;
      return { ...inv, status: "pending", expiresAt: newExpiresAt };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async updateInvitationStatus(db, inviteId, status, acceptedByUserId) {
    try {
      if (status === "accepted") {
        await db`
          UPDATE public.organization_invitations
          SET status = 'accepted', accepted_at = now(), accepted_by_user_id = ${acceptedByUserId ?? null}
          WHERE id = ${inviteId}::uuid
        `;
        return;
      }
      await db`
        UPDATE public.organization_invitations
        SET status = ${status}
        WHERE id = ${inviteId}::uuid
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async addMember(db, member) {
    try {
      await db`
        INSERT INTO public.workspace_members (id, workspace_id, user_id, email, role, status, joined_at, invited_by)
        VALUES (
          ${member.id}::uuid, ${member.workspaceId}::uuid, ${member.userId},
          ${member.email}, ${member.role}, ${member.status},
          ${member.joinedAt}::timestamptz, ${member.invitedBy ?? ""}
        )
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async ensureEnterpriseForOrg(db, clerkOrgId, name, slug, ownerUserId) {
    try {
      const rows = await db`
        INSERT INTO public.workspaces (
          id, name, slug, type, plan, owner_user_id, seat_limit, subscription_status, clerk_org_id
        )
        VALUES (
          gen_random_uuid(), ${name}, ${slug}, 'enterprise', 'enterprise', ${ownerUserId}, 25, 'active', ${clerkOrgId}
        )
        ON CONFLICT (clerk_org_id) WHERE clerk_org_id IS NOT NULL AND deleted_at IS NULL
        DO UPDATE SET
          name = EXCLUDED.name,
          slug = EXCLUDED.slug,
          updated_at = now()
        RETURNING id::text AS id
      `;
      const wsId = rows[0]?.id;
      if (!wsId) throw notFound("Workspace could not be provisioned.");
      return await this.getWorkspaceById(db, wsId);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async softDeleteByClerkOrgId(db, clerkOrgId) {
    try {
      await db`
        UPDATE public.workspace_members wm
        SET status = 'suspended'
        FROM public.workspaces w
        WHERE wm.workspace_id = w.id AND w.clerk_org_id = ${clerkOrgId}
      `;
      await db`
        UPDATE public.workspaces
        SET deleted_at = now(), updated_at = now()
        WHERE clerk_org_id = ${clerkOrgId} AND deleted_at IS NULL
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async syncClerkMembership(db, clerkOrgId, userId, email, role) {
    try {
      await db`
        INSERT INTO public.workspace_members (workspace_id, user_id, email, role, status)
        SELECT w.id, ${userId}, NULLIF(${email}, ''), ${role}, 'active'
        FROM public.workspaces w
        WHERE w.clerk_org_id = ${clerkOrgId} AND w.deleted_at IS NULL
        ON CONFLICT (workspace_id, user_id) DO UPDATE SET
          email = COALESCE(NULLIF(EXCLUDED.email, ''), public.workspace_members.email),
          role = EXCLUDED.role,
          status = 'active'
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async revokeClerkMembership(db, clerkOrgId, userId) {
    try {
      await db`
        UPDATE public.workspace_members wm
        SET status = 'suspended'
        FROM public.workspaces w
        WHERE wm.workspace_id = w.id AND w.clerk_org_id = ${clerkOrgId} AND wm.user_id = ${userId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
};

// src/http/context.ts
function scheduleBackground(c, promise, label = "background_task") {
  const safe = promise.catch((err) => {
    logStructured("warn", "background_task_failed", {
      task: label,
      error: err instanceof Error ? err.message : String(err)
    });
  });
  try {
    c.executionCtx.waitUntil(safe);
  } catch {
    void safe;
  }
}
__name(scheduleBackground, "scheduleBackground");

// src/http/middleware/apiKeyAuth.ts
var API_KEY_PREFIX = "fv_live_";
var CACHE_NAMESPACE = "apikey";
var CACHE_TTL_SEC = 60;
var TOUCH_INTERVAL_MS = 5 * 60 * 1e3;
function extractRawApiKey(req) {
  const xKey = req.headers.get("X-API-Key")?.trim();
  if (xKey && xKey.startsWith(API_KEY_PREFIX)) {
    return xKey;
  }
  const auth = req.headers.get("Authorization")?.trim();
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim();
    if (token.startsWith(API_KEY_PREFIX)) {
      return token;
    }
  }
  return null;
}
__name(extractRawApiKey, "extractRawApiKey");
async function invalidateApiKeyCache(keyHash) {
  await deleteEdgeCacheKey(CACHE_NAMESPACE, keyHash);
}
__name(invalidateApiKeyCache, "invalidateApiKeyCache");
async function revokeCreatorKeysInWorkspace(tx, workspaceId, targetUserId, revokedBy) {
  const rows = await tx`
    UPDATE public.developer_api_keys
    SET revoked_at = now(), revoked_by = ${revokedBy}
    WHERE workspace_id = ${workspaceId}::uuid
      AND created_by = ${targetUserId}
      AND revoked_at IS NULL
    RETURNING key_hash
  `;
  return rows.map((r) => r.key_hash);
}
__name(revokeCreatorKeysInWorkspace, "revokeCreatorKeysInWorkspace");
var optionalApiKeyAuth = /* @__PURE__ */ __name(async (c, next) => {
  const rawKey2 = extractRawApiKey(c.req.raw);
  if (!rawKey2) {
    await next();
    return;
  }
  const keyHash = await sha256Hex(rawKey2);
  let ctx = await readEdgeCacheJson(CACHE_NAMESPACE, keyHash);
  if (!ctx) {
    const sql = c.get("getSql")();
    const rows = await sql`
      SELECT
        k.id::text AS id,
        k.workspace_id::text AS workspace_id,
        k.created_by,
        k.scopes,
        k.revoked_at,
        k.expires_at,
        k.last_used_at,
        w.deleted_at AS ws_deleted_at,
        w.plan AS ws_plan,
        w.subscription_status AS ws_status,
        wm.status AS creator_status,
        wm.role AS creator_role
      FROM public.developer_api_keys k
      JOIN public.workspaces w ON w.id = k.workspace_id
      LEFT JOIN public.workspace_members wm
        ON wm.workspace_id = k.workspace_id AND wm.user_id = k.created_by
      WHERE k.key_hash = ${keyHash}
      LIMIT 1
    `;
    const row = rows[0];
    if (!row || row.revoked_at || row.ws_deleted_at) {
      throw new AppError({
        status: 401,
        code: ErrorCodes.AuthSessionRevoked,
        message: "Invalid or revoked API key."
      });
    }
    if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
      throw new AppError({
        status: 401,
        code: ErrorCodes.AuthTokenExpired,
        message: "API key expired."
      });
    }
    if (row.creator_status !== "active" || row.creator_role !== "admin") {
      throw new AppError({
        status: 401,
        code: ErrorCodes.AuthSessionRevoked,
        message: "API key creator is no longer an active workspace admin."
      });
    }
    ctx = {
      keyId: row.id,
      workspaceId: row.workspace_id,
      createdBy: row.created_by,
      scopes: Array.isArray(row.scopes) ? row.scopes : [],
      subscriptionStatus: row.ws_status,
      plan: row.ws_plan,
      lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null
    };
    scheduleBackground(c, writeEdgeCacheJson(CACHE_NAMESPACE, keyHash, ctx, CACHE_TTL_SEC, 60), "apikey_cache_put");
  }
  const headerWs = (c.req.header("X-Workspace-Id") ?? c.req.header("X-Org-Id") ?? "").trim();
  if (headerWs && headerWs !== ctx.workspaceId) {
    throw new AppError({
      status: 403,
      code: ErrorCodes.ForbiddenWorkspace,
      message: "API key cannot access another workspace."
    });
  }
  if (c.env.RATE_LIMITER_STD) {
    const rl = await c.env.RATE_LIMITER_STD.limit({ key: `apikey:${ctx.keyId}` });
    if (!rl.success) {
      throw new AppError({
        status: 429,
        code: ErrorCodes.RateLimited,
        message: "API key rate limit exceeded."
      });
    }
  }
  const lastMs = ctx.lastUsedAt ? new Date(ctx.lastUsedAt).getTime() : 0;
  if (Date.now() - lastMs > TOUCH_INTERVAL_MS) {
    const sql = c.get("getSql")();
    const ip = c.req.header("CF-Connecting-IP") ?? "";
    scheduleBackground(
      c,
      sql`
        UPDATE public.developer_api_keys
        SET last_used_at = now(), last_used_ip = ${ip}
        WHERE id = ${ctx.keyId}::uuid
          AND (last_used_at IS NULL OR last_used_at < now() - interval '5 minutes')
      `,
      "apikey_touch"
    );
  }
  c.set("apiKey", ctx);
  c.set("activeWorkspaceId", ctx.workspaceId);
  await next();
}, "optionalApiKeyAuth");
var blockApiKeySessionOnly = /* @__PURE__ */ __name(async (c, next) => {
  if (c.get("apiKey")) {
    throw new AppError({
      status: 403,
      code: ErrorCodes.Forbidden,
      message: "This endpoint requires an authenticated user session."
    });
  }
  await next();
}, "blockApiKeySessionOnly");

// src/service/authService.ts
var AUTH_SNAPSHOT_TTL_SECONDS = 180;
function authSnapshotCacheKey(userId, orgId) {
  return `cache:auth:v2:${userId}:${orgId || "personal"}`;
}
__name(authSnapshotCacheKey, "authSnapshotCacheKey");
async function invalidateUserAuthCache(_kv, userId, orgIds = []) {
  if (!userId) return;
  const targets = /* @__PURE__ */ new Set(["", ...orgIds.map((o) => o.trim()).filter(Boolean)]);
  await Promise.all(
    Array.from(targets).map(
      (orgId) => deleteEdgeCacheKey("auth_snap", authSnapshotCacheKey(userId, orgId))
    )
  );
}
__name(invalidateUserAuthCache, "invalidateUserAuthCache");
function effectivePermissionsForPlanAndRole(plan, role) {
  if (role === Roles.Viewer) {
    return ["ebook:view"];
  }
  if (plan === Plans.Enterprise && role === Roles.Admin) {
    return [
      "ebook:view",
      "ebook:generate",
      "ebook:edit",
      "ebook:delete",
      "ebook:share",
      "org:create",
      "org:manage_members"
    ];
  }
  if (plan === Plans.Standard || plan === Plans.Enterprise) {
    return ["ebook:view", "ebook:generate", "ebook:edit", "ebook:delete", "ebook:share"];
  }
  return ["ebook:view", "ebook:generate", "ebook:edit", "ebook:delete", "ebook:share"];
}
__name(effectivePermissionsForPlanAndRole, "effectivePermissionsForPlanAndRole");
var AuthService = class {
  static {
    __name(this, "AuthService");
  }
  cfg;
  users = new UserRepo();
  workspaces = new WorkspaceRepo();
  sharing = new SharingRepo();
  clerkApi;
  constructor(cfg) {
    this.cfg = cfg;
    this.clerkApi = new ClerkApiClient(cfg.clerkSecretKey);
  }
  async getAccessSnapshot(sql, _kv, identity, requestedOrgId = "") {
    const orgId = requestedOrgId.trim();
    const cacheKey = authSnapshotCacheKey(identity.clerkUserId, orgId);
    const cached = await readEdgeCacheJson("auth_snap", cacheKey);
    if (cached) {
      return cached;
    }
    const snap = await withTx(
      sql,
      async (tx) => this.buildSnapshot(tx, identity, orgId),
      identity
    );
    await writeEdgeCacheJson("auth_snap", cacheKey, snap, AUTH_SNAPSHOT_TTL_SECONDS, 60);
    return snap;
  }
  async buildSnapshot(db, identity, requestedOrgId) {
    let user = await this.users.getById(db, identity.clerkUserId).catch(() => null);
    if (!user || !user.email || !user.name) {
      let email = identity.email;
      let name = identity.name;
      let avatarUrl = "";
      if ((!email || !name) && this.cfg.clerkSecretKey) {
        const remote = await this.clerkApi.fetchUserProfile(identity.clerkUserId).catch(() => null);
        if (remote) {
          if (!email) email = remote.email;
          if (!name) name = remote.name;
          avatarUrl = remote.imageUrl;
        }
      }
      await this.users.upsertClerkIdentity(db, {
        userId: identity.clerkUserId,
        email,
        name,
        avatarUrl,
        emailVerified: identity.emailVerified,
        clerkUpdatedAt: /* @__PURE__ */ new Date()
      });
      user = await this.users.getById(db, identity.clerkUserId);
    }
    if (user.isSuspended) {
      throw forbidden(ErrorCodes.AccountSuspended, "Account is suspended.");
    }
    const [summaries, usage, sharesUsedToday] = await Promise.all([
      this.workspaces.listForUser(db, identity.clerkUserId),
      this.users.getUsageStats(db, user.id),
      this.sharing.sharesUsedToday(db, user.id)
    ]);
    let personalWs = summaries.find((s) => s.workspace.type === WorkspaceTypes.Personal)?.workspace ?? null;
    if (!personalWs) {
      const created = await this.workspaces.ensurePersonal(db, identity.clerkUserId, user.email, user.name);
      personalWs = created.workspace;
    }
    const organizations = [];
    let activeOrg = null;
    let effectiveRole = Roles.Admin;
    for (const summary of summaries) {
      if (summary.workspace.type !== WorkspaceTypes.Enterprise) continue;
      organizations.push({
        id: summary.workspace.id,
        name: summary.workspace.name,
        slug: summary.workspace.slug,
        role: summary.role,
        status: "active",
        billingStatus: summary.workspace.subscriptionStatus
      });
      if (requestedOrgId && summary.workspace.id === requestedOrgId) {
        activeOrg = {
          orgId: summary.workspace.id,
          orgName: summary.workspace.name,
          orgSlug: summary.workspace.slug,
          role: summary.role,
          status: "active",
          billingStatus: isWorkspaceFrozen(summary.workspace) ? "frozen" : "active",
          adminUserId: summary.workspace.ownerUserId
        };
        effectiveRole = summary.role;
      }
    }
    const plan = user.plan && user.plan !== Plans.Free ? user.plan : personalWs.plan;
    const permissions = effectivePermissionsForPlanAndRole(plan, effectiveRole);
    let dailyLimit = FREE_DAILY_SHARE_LIMIT;
    let maxLifetimeEbooks = 3;
    let storageLimitBytes = 1024 * 1024 * 1024;
    if (plan === Plans.Standard) {
      dailyLimit = STANDARD_DAILY_SHARE_LIMIT;
      maxLifetimeEbooks = null;
      storageLimitBytes = 25 * 1024 * 1024 * 1024;
    } else if (plan === Plans.Enterprise) {
      dailyLimit = null;
      maxLifetimeEbooks = null;
      storageLimitBytes = 250 * 1024 * 1024 * 1024;
    }
    const sharesRemainingToday = dailyLimit === null ? null : Math.max(0, dailyLimit - sharesUsedToday);
    const ebooksRemaining = maxLifetimeEbooks === null ? null : Math.max(0, maxLifetimeEbooks - usage.count);
    const now = /* @__PURE__ */ new Date();
    const resetsAtUtc = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
    ).toISOString();
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        plan,
        role: effectiveRole,
        status: "active",
        isSuspended: user.isSuspended,
        ebooksGeneratedCount: usage.count,
        storageUsedBytes: usage.totalBytes,
        billingStatus: user.billingStatus
      },
      planConfig: {
        slug: plan,
        canShareLinks: true,
        dailyShareLimit: dailyLimit
      },
      organization: activeOrg,
      organizations,
      sharesUsedToday,
      shareQuota: {
        usedToday: sharesUsedToday,
        dailyLimit,
        resetsAtUtc
      },
      permissions,
      quotas: {
        maxLifetimeEbooks,
        ebooksUsed: usage.count,
        ebooksRemaining,
        dailyShareLimit: dailyLimit,
        sharesUsedToday,
        sharesRemainingToday,
        resetsAtUtc,
        allowOrgs: plan === Plans.Enterprise,
        storageUsedBytes: usage.totalBytes,
        storageLimitBytes
      }
    };
  }
  async getProviderOAuthToken(clerkUserId, provider, requiredScopes = []) {
    if (!this.cfg.clerkSecretKey) {
      throw serviceUnavailable("Clerk client is not configured.");
    }
    return this.clerkApi.fetchOAuthAccessToken(clerkUserId, provider, requiredScopes);
  }
  async deleteAccount(sql, kv, r2, clerkUserId, waitUntil) {
    const { r2Keys, revokedKeyHashes } = await withTx(
      sql,
      async (tx) => {
        const keys = await this.users.collectOwnedR2Keys(tx, clerkUserId);
        const keyRows = await tx`
          UPDATE public.developer_api_keys
          SET revoked_at = now(), revoked_by = ${clerkUserId}
          WHERE (created_by = ${clerkUserId} OR owner_id = ${clerkUserId})
            AND revoked_at IS NULL
          RETURNING key_hash
        `.catch(() => []);
        await this.users.deleteAccountCascade(tx, clerkUserId);
        return {
          r2Keys: keys,
          revokedKeyHashes: keyRows.map((r) => r.key_hash).filter(Boolean)
        };
      },
      { clerkUserId }
    );
    const cleanupTask = (async () => {
      await Promise.all([
        invalidateUserAuthCache(kv, clerkUserId),
        ...revokedKeyHashes.map((h) => invalidateApiKeyCache(h)),
        kv ? kv.put(`revoked_uid:${clerkUserId}`, "1", { expirationTtl: 300 }).catch(() => void 0) : Promise.resolve()
      ]);
      if (r2.hasBucket() && r2Keys.length > 0) {
        await r2.deleteObjects(r2Keys).catch(() => void 0);
      }
      if (this.cfg.clerkSecretKey) {
        await this.clerkApi.revokeUserSessions(clerkUserId).catch((err) => {
          logStructured("warn", "clerk_session_revoke_failed", {
            user_id: clerkUserId,
            error: err instanceof Error ? err.message : "unknown"
          });
        });
        await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(clerkUserId)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${this.cfg.clerkSecretKey}` },
          signal: AbortSignal.timeout(5e3)
        }).catch(() => void 0);
      }
    })();
    if (waitUntil) {
      waitUntil(cleanupTask);
    } else {
      await cleanupTask;
    }
  }
  static wrapMissingSecretError(msg) {
    return new AppError({ status: 503, code: ErrorCodes.ServiceUnavailable, message: msg });
  }
};

// src/http/httpx/respond.ts
function writeJson(c, status, payload) {
  return c.json(payload, status);
}
__name(writeJson, "writeJson");
function writeNoContent(c) {
  return c.body(null, 204);
}
__name(writeNoContent, "writeNoContent");
function writeError(c, err) {
  const appErr = asAppError(err);
  const requestId = c.get("requestId") ?? "";
  const summaryMsg = appErr.status >= 500 && appErr.cause instanceof Error ? appErr.cause.message : appErr.message;
  c.set("errorSummary", formatRequestErrorSummary(appErr.code, summaryMsg));
  if (appErr.status >= 500) {
    const causeMsg = appErr.cause instanceof Error ? appErr.cause.message : appErr.cause !== void 0 ? String(appErr.cause) : "<none>";
    logStructured("error", "request failed", {
      request_id: requestId,
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      code: appErr.code,
      status: appErr.status,
      cause: causeMsg
    });
  }
  if (requestId) {
    c.header("X-Request-ID", requestId);
  }
  const meta = { ...appErr.meta ?? {} };
  if (appErr.retryAfter && appErr.retryAfter > 0) {
    c.header("Retry-After", String(appErr.retryAfter));
    if (meta.retryAfterSeconds === void 0) {
      meta.retryAfterSeconds = appErr.retryAfter;
    }
  }
  const body = {
    status: appErr.status,
    code: appErr.code,
    message: appErr.message,
    ...requestId ? { requestId } : {},
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    retryable: appErr.isRetryable(),
    ...appErr.details && appErr.details.length > 0 ? { errors: appErr.details } : {},
    ...Object.keys(meta).length > 0 ? { meta } : {}
  };
  return c.json(body, appErr.status);
}
__name(writeError, "writeError");

// src/http/handlers/authHandler.ts
async function handleGetMeAccess(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim() || (c.req.query("orgId") ?? "").trim();
  const authSvc = new AuthService(c.get("config"));
  const snap = await authSvc.getAccessSnapshot(c.get("getSql")(), c.env.CACHE_KV, identity, orgId);
  return writeJson(c, 200, snap);
}
__name(handleGetMeAccess, "handleGetMeAccess");
async function handleGetOAuthConnection(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const provider = (c.req.param("provider") ?? "").trim();
  const authSvc = new AuthService(c.get("config"));
  const info = await authSvc.getProviderOAuthToken(identity.clerkUserId, provider);
  return writeJson(c, 200, {
    connected: true,
    provider: info.provider,
    scopes: info.scopes
  });
}
__name(handleGetOAuthConnection, "handleGetOAuthConnection");
async function handleDeleteAccount(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const authSvc = new AuthService(c.get("config"));
  let waitUntil;
  try {
    const execCtx = c.executionCtx;
    waitUntil = /* @__PURE__ */ __name((p) => execCtx.waitUntil(p), "waitUntil");
  } catch {
    waitUntil = void 0;
  }
  await authSvc.deleteAccount(
    c.get("getSql")(),
    c.env.CACHE_KV,
    c.get("r2"),
    identity.clerkUserId,
    waitUntil
  );
  return writeJson(c, 200, { deleted: true, userId: identity.clerkUserId });
}
__name(handleDeleteAccount, "handleDeleteAccount");

// node_modules/zod/v3/external.js
var external_exports = {};
__export(external_exports, {
  BRAND: () => BRAND,
  DIRTY: () => DIRTY,
  EMPTY_PATH: () => EMPTY_PATH,
  INVALID: () => INVALID,
  NEVER: () => NEVER,
  OK: () => OK,
  ParseStatus: () => ParseStatus,
  Schema: () => ZodType,
  ZodAny: () => ZodAny,
  ZodArray: () => ZodArray,
  ZodBigInt: () => ZodBigInt,
  ZodBoolean: () => ZodBoolean,
  ZodBranded: () => ZodBranded,
  ZodCatch: () => ZodCatch,
  ZodDate: () => ZodDate,
  ZodDefault: () => ZodDefault,
  ZodDiscriminatedUnion: () => ZodDiscriminatedUnion,
  ZodEffects: () => ZodEffects,
  ZodEnum: () => ZodEnum,
  ZodError: () => ZodError,
  ZodFirstPartyTypeKind: () => ZodFirstPartyTypeKind,
  ZodFunction: () => ZodFunction,
  ZodIntersection: () => ZodIntersection,
  ZodIssueCode: () => ZodIssueCode,
  ZodLazy: () => ZodLazy,
  ZodLiteral: () => ZodLiteral,
  ZodMap: () => ZodMap,
  ZodNaN: () => ZodNaN,
  ZodNativeEnum: () => ZodNativeEnum,
  ZodNever: () => ZodNever,
  ZodNull: () => ZodNull,
  ZodNullable: () => ZodNullable,
  ZodNumber: () => ZodNumber,
  ZodObject: () => ZodObject,
  ZodOptional: () => ZodOptional,
  ZodParsedType: () => ZodParsedType,
  ZodPipeline: () => ZodPipeline,
  ZodPromise: () => ZodPromise,
  ZodReadonly: () => ZodReadonly,
  ZodRecord: () => ZodRecord,
  ZodSchema: () => ZodType,
  ZodSet: () => ZodSet,
  ZodString: () => ZodString,
  ZodSymbol: () => ZodSymbol,
  ZodTransformer: () => ZodEffects,
  ZodTuple: () => ZodTuple,
  ZodType: () => ZodType,
  ZodUndefined: () => ZodUndefined,
  ZodUnion: () => ZodUnion,
  ZodUnknown: () => ZodUnknown,
  ZodVoid: () => ZodVoid,
  addIssueToContext: () => addIssueToContext,
  any: () => anyType,
  array: () => arrayType,
  bigint: () => bigIntType,
  boolean: () => booleanType,
  coerce: () => coerce,
  custom: () => custom,
  date: () => dateType,
  datetimeRegex: () => datetimeRegex,
  defaultErrorMap: () => en_default,
  discriminatedUnion: () => discriminatedUnionType,
  effect: () => effectsType,
  enum: () => enumType,
  function: () => functionType,
  getErrorMap: () => getErrorMap,
  getParsedType: () => getParsedType,
  instanceof: () => instanceOfType,
  intersection: () => intersectionType,
  isAborted: () => isAborted,
  isAsync: () => isAsync,
  isDirty: () => isDirty,
  isValid: () => isValid,
  late: () => late,
  lazy: () => lazyType,
  literal: () => literalType,
  makeIssue: () => makeIssue,
  map: () => mapType,
  nan: () => nanType,
  nativeEnum: () => nativeEnumType,
  never: () => neverType,
  null: () => nullType,
  nullable: () => nullableType,
  number: () => numberType,
  object: () => objectType,
  objectUtil: () => objectUtil,
  oboolean: () => oboolean,
  onumber: () => onumber,
  optional: () => optionalType,
  ostring: () => ostring,
  pipeline: () => pipelineType,
  preprocess: () => preprocessType,
  promise: () => promiseType,
  quotelessJson: () => quotelessJson,
  record: () => recordType,
  set: () => setType,
  setErrorMap: () => setErrorMap,
  strictObject: () => strictObjectType,
  string: () => stringType,
  symbol: () => symbolType,
  transformer: () => effectsType,
  tuple: () => tupleType,
  undefined: () => undefinedType,
  union: () => unionType,
  unknown: () => unknownType,
  util: () => util,
  void: () => voidType
});

// node_modules/zod/v3/helpers/util.js
var util;
(function(util2) {
  util2.assertEqual = (_) => {
  };
  function assertIs(_arg) {
  }
  __name(assertIs, "assertIs");
  util2.assertIs = assertIs;
  function assertNever(_x) {
    throw new Error();
  }
  __name(assertNever, "assertNever");
  util2.assertNever = assertNever;
  util2.arrayToEnum = (items) => {
    const obj = {};
    for (const item of items) {
      obj[item] = item;
    }
    return obj;
  };
  util2.getValidEnumValues = (obj) => {
    const validKeys = util2.objectKeys(obj).filter((k) => typeof obj[obj[k]] !== "number");
    const filtered = {};
    for (const k of validKeys) {
      filtered[k] = obj[k];
    }
    return util2.objectValues(filtered);
  };
  util2.objectValues = (obj) => {
    return util2.objectKeys(obj).map(function(e) {
      return obj[e];
    });
  };
  util2.objectKeys = typeof Object.keys === "function" ? (obj) => Object.keys(obj) : (object) => {
    const keys = [];
    for (const key in object) {
      if (Object.prototype.hasOwnProperty.call(object, key)) {
        keys.push(key);
      }
    }
    return keys;
  };
  util2.find = (arr, checker) => {
    for (const item of arr) {
      if (checker(item))
        return item;
    }
    return void 0;
  };
  util2.isInteger = typeof Number.isInteger === "function" ? (val) => Number.isInteger(val) : (val) => typeof val === "number" && Number.isFinite(val) && Math.floor(val) === val;
  function joinValues(array, separator = " | ") {
    return array.map((val) => typeof val === "string" ? `'${val}'` : val).join(separator);
  }
  __name(joinValues, "joinValues");
  util2.joinValues = joinValues;
  util2.jsonStringifyReplacer = (_, value) => {
    if (typeof value === "bigint") {
      return value.toString();
    }
    return value;
  };
})(util || (util = {}));
var objectUtil;
(function(objectUtil2) {
  objectUtil2.mergeShapes = (first, second) => {
    return {
      ...first,
      ...second
      // second overwrites first
    };
  };
})(objectUtil || (objectUtil = {}));
var ZodParsedType = util.arrayToEnum([
  "string",
  "nan",
  "number",
  "integer",
  "float",
  "boolean",
  "date",
  "bigint",
  "symbol",
  "function",
  "undefined",
  "null",
  "array",
  "object",
  "unknown",
  "promise",
  "void",
  "never",
  "map",
  "set"
]);
var getParsedType = /* @__PURE__ */ __name((data) => {
  const t = typeof data;
  switch (t) {
    case "undefined":
      return ZodParsedType.undefined;
    case "string":
      return ZodParsedType.string;
    case "number":
      return Number.isNaN(data) ? ZodParsedType.nan : ZodParsedType.number;
    case "boolean":
      return ZodParsedType.boolean;
    case "function":
      return ZodParsedType.function;
    case "bigint":
      return ZodParsedType.bigint;
    case "symbol":
      return ZodParsedType.symbol;
    case "object":
      if (Array.isArray(data)) {
        return ZodParsedType.array;
      }
      if (data === null) {
        return ZodParsedType.null;
      }
      if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
        return ZodParsedType.promise;
      }
      if (typeof Map !== "undefined" && data instanceof Map) {
        return ZodParsedType.map;
      }
      if (typeof Set !== "undefined" && data instanceof Set) {
        return ZodParsedType.set;
      }
      if (typeof Date !== "undefined" && data instanceof Date) {
        return ZodParsedType.date;
      }
      return ZodParsedType.object;
    default:
      return ZodParsedType.unknown;
  }
}, "getParsedType");

// node_modules/zod/v3/ZodError.js
var ZodIssueCode = util.arrayToEnum([
  "invalid_type",
  "invalid_literal",
  "custom",
  "invalid_union",
  "invalid_union_discriminator",
  "invalid_enum_value",
  "unrecognized_keys",
  "invalid_arguments",
  "invalid_return_type",
  "invalid_date",
  "invalid_string",
  "too_small",
  "too_big",
  "invalid_intersection_types",
  "not_multiple_of",
  "not_finite"
]);
var quotelessJson = /* @__PURE__ */ __name((obj) => {
  const json = JSON.stringify(obj, null, 2);
  return json.replace(/"([^"]+)":/g, "$1:");
}, "quotelessJson");
var ZodError = class _ZodError extends Error {
  static {
    __name(this, "ZodError");
  }
  get errors() {
    return this.issues;
  }
  constructor(issues) {
    super();
    this.issues = [];
    this.addIssue = (sub) => {
      this.issues = [...this.issues, sub];
    };
    this.addIssues = (subs = []) => {
      this.issues = [...this.issues, ...subs];
    };
    const actualProto = new.target.prototype;
    if (Object.setPrototypeOf) {
      Object.setPrototypeOf(this, actualProto);
    } else {
      this.__proto__ = actualProto;
    }
    this.name = "ZodError";
    this.issues = issues;
  }
  format(_mapper) {
    const mapper = _mapper || function(issue) {
      return issue.message;
    };
    const fieldErrors = { _errors: [] };
    const processError = /* @__PURE__ */ __name((error) => {
      for (const issue of error.issues) {
        if (issue.code === "invalid_union") {
          issue.unionErrors.map(processError);
        } else if (issue.code === "invalid_return_type") {
          processError(issue.returnTypeError);
        } else if (issue.code === "invalid_arguments") {
          processError(issue.argumentsError);
        } else if (issue.path.length === 0) {
          fieldErrors._errors.push(mapper(issue));
        } else {
          let curr = fieldErrors;
          let i = 0;
          while (i < issue.path.length) {
            const el = issue.path[i];
            const terminal = i === issue.path.length - 1;
            if (!terminal) {
              curr[el] = curr[el] || { _errors: [] };
            } else {
              curr[el] = curr[el] || { _errors: [] };
              curr[el]._errors.push(mapper(issue));
            }
            curr = curr[el];
            i++;
          }
        }
      }
    }, "processError");
    processError(this);
    return fieldErrors;
  }
  static assert(value) {
    if (!(value instanceof _ZodError)) {
      throw new Error(`Not a ZodError: ${value}`);
    }
  }
  toString() {
    return this.message;
  }
  get message() {
    return JSON.stringify(this.issues, util.jsonStringifyReplacer, 2);
  }
  get isEmpty() {
    return this.issues.length === 0;
  }
  flatten(mapper = (issue) => issue.message) {
    const fieldErrors = {};
    const formErrors = [];
    for (const sub of this.issues) {
      if (sub.path.length > 0) {
        const firstEl = sub.path[0];
        fieldErrors[firstEl] = fieldErrors[firstEl] || [];
        fieldErrors[firstEl].push(mapper(sub));
      } else {
        formErrors.push(mapper(sub));
      }
    }
    return { formErrors, fieldErrors };
  }
  get formErrors() {
    return this.flatten();
  }
};
ZodError.create = (issues) => {
  const error = new ZodError(issues);
  return error;
};

// node_modules/zod/v3/locales/en.js
var errorMap = /* @__PURE__ */ __name((issue, _ctx) => {
  let message2;
  switch (issue.code) {
    case ZodIssueCode.invalid_type:
      if (issue.received === ZodParsedType.undefined) {
        message2 = "Required";
      } else {
        message2 = `Expected ${issue.expected}, received ${issue.received}`;
      }
      break;
    case ZodIssueCode.invalid_literal:
      message2 = `Invalid literal value, expected ${JSON.stringify(issue.expected, util.jsonStringifyReplacer)}`;
      break;
    case ZodIssueCode.unrecognized_keys:
      message2 = `Unrecognized key(s) in object: ${util.joinValues(issue.keys, ", ")}`;
      break;
    case ZodIssueCode.invalid_union:
      message2 = `Invalid input`;
      break;
    case ZodIssueCode.invalid_union_discriminator:
      message2 = `Invalid discriminator value. Expected ${util.joinValues(issue.options)}`;
      break;
    case ZodIssueCode.invalid_enum_value:
      message2 = `Invalid enum value. Expected ${util.joinValues(issue.options)}, received '${issue.received}'`;
      break;
    case ZodIssueCode.invalid_arguments:
      message2 = `Invalid function arguments`;
      break;
    case ZodIssueCode.invalid_return_type:
      message2 = `Invalid function return type`;
      break;
    case ZodIssueCode.invalid_date:
      message2 = `Invalid date`;
      break;
    case ZodIssueCode.invalid_string:
      if (typeof issue.validation === "object") {
        if ("includes" in issue.validation) {
          message2 = `Invalid input: must include "${issue.validation.includes}"`;
          if (typeof issue.validation.position === "number") {
            message2 = `${message2} at one or more positions greater than or equal to ${issue.validation.position}`;
          }
        } else if ("startsWith" in issue.validation) {
          message2 = `Invalid input: must start with "${issue.validation.startsWith}"`;
        } else if ("endsWith" in issue.validation) {
          message2 = `Invalid input: must end with "${issue.validation.endsWith}"`;
        } else {
          util.assertNever(issue.validation);
        }
      } else if (issue.validation !== "regex") {
        message2 = `Invalid ${issue.validation}`;
      } else {
        message2 = "Invalid";
      }
      break;
    case ZodIssueCode.too_small:
      if (issue.type === "array")
        message2 = `Array must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `more than`} ${issue.minimum} element(s)`;
      else if (issue.type === "string")
        message2 = `String must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `over`} ${issue.minimum} character(s)`;
      else if (issue.type === "number")
        message2 = `Number must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${issue.minimum}`;
      else if (issue.type === "bigint")
        message2 = `Number must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${issue.minimum}`;
      else if (issue.type === "date")
        message2 = `Date must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${new Date(Number(issue.minimum))}`;
      else
        message2 = "Invalid input";
      break;
    case ZodIssueCode.too_big:
      if (issue.type === "array")
        message2 = `Array must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `less than`} ${issue.maximum} element(s)`;
      else if (issue.type === "string")
        message2 = `String must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `under`} ${issue.maximum} character(s)`;
      else if (issue.type === "number")
        message2 = `Number must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "bigint")
        message2 = `BigInt must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "date")
        message2 = `Date must be ${issue.exact ? `exactly` : issue.inclusive ? `smaller than or equal to` : `smaller than`} ${new Date(Number(issue.maximum))}`;
      else
        message2 = "Invalid input";
      break;
    case ZodIssueCode.custom:
      message2 = `Invalid input`;
      break;
    case ZodIssueCode.invalid_intersection_types:
      message2 = `Intersection results could not be merged`;
      break;
    case ZodIssueCode.not_multiple_of:
      message2 = `Number must be a multiple of ${issue.multipleOf}`;
      break;
    case ZodIssueCode.not_finite:
      message2 = "Number must be finite";
      break;
    default:
      message2 = _ctx.defaultError;
      util.assertNever(issue);
  }
  return { message: message2 };
}, "errorMap");
var en_default = errorMap;

// node_modules/zod/v3/errors.js
var overrideErrorMap = en_default;
function setErrorMap(map) {
  overrideErrorMap = map;
}
__name(setErrorMap, "setErrorMap");
function getErrorMap() {
  return overrideErrorMap;
}
__name(getErrorMap, "getErrorMap");

// node_modules/zod/v3/helpers/parseUtil.js
var makeIssue = /* @__PURE__ */ __name((params) => {
  const { data, path, errorMaps, issueData } = params;
  const fullPath = [...path, ...issueData.path || []];
  const fullIssue = {
    ...issueData,
    path: fullPath
  };
  if (issueData.message !== void 0) {
    return {
      ...issueData,
      path: fullPath,
      message: issueData.message
    };
  }
  let errorMessage = "";
  const maps = errorMaps.filter((m) => !!m).slice().reverse();
  for (const map of maps) {
    errorMessage = map(fullIssue, { data, defaultError: errorMessage }).message;
  }
  return {
    ...issueData,
    path: fullPath,
    message: errorMessage
  };
}, "makeIssue");
var EMPTY_PATH = [];
function addIssueToContext(ctx, issueData) {
  const overrideMap = getErrorMap();
  const issue = makeIssue({
    issueData,
    data: ctx.data,
    path: ctx.path,
    errorMaps: [
      ctx.common.contextualErrorMap,
      // contextual error map is first priority
      ctx.schemaErrorMap,
      // then schema-bound map if available
      overrideMap,
      // then global override map
      overrideMap === en_default ? void 0 : en_default
      // then global default map
    ].filter((x) => !!x)
  });
  ctx.common.issues.push(issue);
}
__name(addIssueToContext, "addIssueToContext");
var ParseStatus = class _ParseStatus {
  static {
    __name(this, "ParseStatus");
  }
  constructor() {
    this.value = "valid";
  }
  dirty() {
    if (this.value === "valid")
      this.value = "dirty";
  }
  abort() {
    if (this.value !== "aborted")
      this.value = "aborted";
  }
  static mergeArray(status, results) {
    const arrayValue = [];
    for (const s of results) {
      if (s.status === "aborted")
        return INVALID;
      if (s.status === "dirty")
        status.dirty();
      arrayValue.push(s.value);
    }
    return { status: status.value, value: arrayValue };
  }
  static async mergeObjectAsync(status, pairs) {
    const syncPairs = [];
    for (const pair of pairs) {
      const key = await pair.key;
      const value = await pair.value;
      syncPairs.push({
        key,
        value
      });
    }
    return _ParseStatus.mergeObjectSync(status, syncPairs);
  }
  static mergeObjectSync(status, pairs) {
    const finalObject = {};
    for (const pair of pairs) {
      const { key, value } = pair;
      if (key.status === "aborted")
        return INVALID;
      if (value.status === "aborted")
        return INVALID;
      if (key.status === "dirty")
        status.dirty();
      if (value.status === "dirty")
        status.dirty();
      if (key.value !== "__proto__" && (typeof value.value !== "undefined" || pair.alwaysSet)) {
        finalObject[key.value] = value.value;
      }
    }
    return { status: status.value, value: finalObject };
  }
};
var INVALID = Object.freeze({
  status: "aborted"
});
var DIRTY = /* @__PURE__ */ __name((value) => ({ status: "dirty", value }), "DIRTY");
var OK = /* @__PURE__ */ __name((value) => ({ status: "valid", value }), "OK");
var isAborted = /* @__PURE__ */ __name((x) => x.status === "aborted", "isAborted");
var isDirty = /* @__PURE__ */ __name((x) => x.status === "dirty", "isDirty");
var isValid = /* @__PURE__ */ __name((x) => x.status === "valid", "isValid");
var isAsync = /* @__PURE__ */ __name((x) => typeof Promise !== "undefined" && x instanceof Promise, "isAsync");

// node_modules/zod/v3/helpers/errorUtil.js
var errorUtil;
(function(errorUtil2) {
  errorUtil2.errToObj = (message2) => typeof message2 === "string" ? { message: message2 } : message2 || {};
  errorUtil2.toString = (message2) => typeof message2 === "string" ? message2 : message2?.message;
})(errorUtil || (errorUtil = {}));

// node_modules/zod/v3/types.js
var ParseInputLazyPath = class {
  static {
    __name(this, "ParseInputLazyPath");
  }
  constructor(parent, value, path, key) {
    this._cachedPath = [];
    this.parent = parent;
    this.data = value;
    this._path = path;
    this._key = key;
  }
  get path() {
    if (!this._cachedPath.length) {
      if (Array.isArray(this._key)) {
        this._cachedPath.push(...this._path, ...this._key);
      } else {
        this._cachedPath.push(...this._path, this._key);
      }
    }
    return this._cachedPath;
  }
};
var handleResult = /* @__PURE__ */ __name((ctx, result) => {
  if (isValid(result)) {
    return { success: true, data: result.value };
  } else {
    if (!ctx.common.issues.length) {
      throw new Error("Validation failed but no issues detected.");
    }
    return {
      success: false,
      get error() {
        if (this._error)
          return this._error;
        const error = new ZodError(ctx.common.issues);
        this._error = error;
        return this._error;
      }
    };
  }
}, "handleResult");
function processCreateParams(params) {
  if (!params)
    return {};
  const { errorMap: errorMap2, invalid_type_error, required_error, description } = params;
  if (errorMap2 && (invalid_type_error || required_error)) {
    throw new Error(`Can't use "invalid_type_error" or "required_error" in conjunction with custom error map.`);
  }
  if (errorMap2)
    return { errorMap: errorMap2, description };
  const customMap = /* @__PURE__ */ __name((iss, ctx) => {
    const { message: message2 } = params;
    if (iss.code === "invalid_enum_value") {
      return { message: message2 ?? ctx.defaultError };
    }
    if (typeof ctx.data === "undefined") {
      return { message: message2 ?? required_error ?? ctx.defaultError };
    }
    if (iss.code !== "invalid_type")
      return { message: ctx.defaultError };
    return { message: message2 ?? invalid_type_error ?? ctx.defaultError };
  }, "customMap");
  return { errorMap: customMap, description };
}
__name(processCreateParams, "processCreateParams");
var ZodType = class {
  static {
    __name(this, "ZodType");
  }
  get description() {
    return this._def.description;
  }
  _getType(input) {
    return getParsedType(input.data);
  }
  _getOrReturnCtx(input, ctx) {
    return ctx || {
      common: input.parent.common,
      data: input.data,
      parsedType: getParsedType(input.data),
      schemaErrorMap: this._def.errorMap,
      path: input.path,
      parent: input.parent
    };
  }
  _processInputParams(input) {
    return {
      status: new ParseStatus(),
      ctx: {
        common: input.parent.common,
        data: input.data,
        parsedType: getParsedType(input.data),
        schemaErrorMap: this._def.errorMap,
        path: input.path,
        parent: input.parent
      }
    };
  }
  _parseSync(input) {
    const result = this._parse(input);
    if (isAsync(result)) {
      throw new Error("Synchronous parse encountered promise.");
    }
    return result;
  }
  _parseAsync(input) {
    const result = this._parse(input);
    return Promise.resolve(result);
  }
  parse(data, params) {
    const result = this.safeParse(data, params);
    if (result.success)
      return result.data;
    throw result.error;
  }
  safeParse(data, params) {
    const ctx = {
      common: {
        issues: [],
        async: params?.async ?? false,
        contextualErrorMap: params?.errorMap
      },
      path: params?.path || [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    const result = this._parseSync({ data, path: ctx.path, parent: ctx });
    return handleResult(ctx, result);
  }
  "~validate"(data) {
    const ctx = {
      common: {
        issues: [],
        async: !!this["~standard"].async
      },
      path: [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    if (!this["~standard"].async) {
      try {
        const result = this._parseSync({ data, path: [], parent: ctx });
        return isValid(result) ? {
          value: result.value
        } : {
          issues: ctx.common.issues
        };
      } catch (err) {
        if (err?.message?.toLowerCase()?.includes("encountered")) {
          this["~standard"].async = true;
        }
        ctx.common = {
          issues: [],
          async: true
        };
      }
    }
    return this._parseAsync({ data, path: [], parent: ctx }).then((result) => isValid(result) ? {
      value: result.value
    } : {
      issues: ctx.common.issues
    });
  }
  async parseAsync(data, params) {
    const result = await this.safeParseAsync(data, params);
    if (result.success)
      return result.data;
    throw result.error;
  }
  async safeParseAsync(data, params) {
    const ctx = {
      common: {
        issues: [],
        contextualErrorMap: params?.errorMap,
        async: true
      },
      path: params?.path || [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    const maybeAsyncResult = this._parse({ data, path: ctx.path, parent: ctx });
    const result = await (isAsync(maybeAsyncResult) ? maybeAsyncResult : Promise.resolve(maybeAsyncResult));
    return handleResult(ctx, result);
  }
  refine(check, message2) {
    const getIssueProperties = /* @__PURE__ */ __name((val) => {
      if (typeof message2 === "string" || typeof message2 === "undefined") {
        return { message: message2 };
      } else if (typeof message2 === "function") {
        return message2(val);
      } else {
        return message2;
      }
    }, "getIssueProperties");
    return this._refinement((val, ctx) => {
      const result = check(val);
      const setError = /* @__PURE__ */ __name(() => ctx.addIssue({
        code: ZodIssueCode.custom,
        ...getIssueProperties(val)
      }), "setError");
      if (typeof Promise !== "undefined" && result instanceof Promise) {
        return result.then((data) => {
          if (!data) {
            setError();
            return false;
          } else {
            return true;
          }
        });
      }
      if (!result) {
        setError();
        return false;
      } else {
        return true;
      }
    });
  }
  refinement(check, refinementData) {
    return this._refinement((val, ctx) => {
      if (!check(val)) {
        ctx.addIssue(typeof refinementData === "function" ? refinementData(val, ctx) : refinementData);
        return false;
      } else {
        return true;
      }
    });
  }
  _refinement(refinement) {
    return new ZodEffects({
      schema: this,
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      effect: { type: "refinement", refinement }
    });
  }
  superRefine(refinement) {
    return this._refinement(refinement);
  }
  constructor(def) {
    this.spa = this.safeParseAsync;
    this._def = def;
    this.parse = this.parse.bind(this);
    this.safeParse = this.safeParse.bind(this);
    this.parseAsync = this.parseAsync.bind(this);
    this.safeParseAsync = this.safeParseAsync.bind(this);
    this.spa = this.spa.bind(this);
    this.refine = this.refine.bind(this);
    this.refinement = this.refinement.bind(this);
    this.superRefine = this.superRefine.bind(this);
    this.optional = this.optional.bind(this);
    this.nullable = this.nullable.bind(this);
    this.nullish = this.nullish.bind(this);
    this.array = this.array.bind(this);
    this.promise = this.promise.bind(this);
    this.or = this.or.bind(this);
    this.and = this.and.bind(this);
    this.transform = this.transform.bind(this);
    this.brand = this.brand.bind(this);
    this.default = this.default.bind(this);
    this.catch = this.catch.bind(this);
    this.describe = this.describe.bind(this);
    this.pipe = this.pipe.bind(this);
    this.readonly = this.readonly.bind(this);
    this.isNullable = this.isNullable.bind(this);
    this.isOptional = this.isOptional.bind(this);
    this["~standard"] = {
      version: 1,
      vendor: "zod",
      validate: /* @__PURE__ */ __name((data) => this["~validate"](data), "validate")
    };
  }
  optional() {
    return ZodOptional.create(this, this._def);
  }
  nullable() {
    return ZodNullable.create(this, this._def);
  }
  nullish() {
    return this.nullable().optional();
  }
  array() {
    return ZodArray.create(this);
  }
  promise() {
    return ZodPromise.create(this, this._def);
  }
  or(option) {
    return ZodUnion.create([this, option], this._def);
  }
  and(incoming) {
    return ZodIntersection.create(this, incoming, this._def);
  }
  transform(transform) {
    return new ZodEffects({
      ...processCreateParams(this._def),
      schema: this,
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      effect: { type: "transform", transform }
    });
  }
  default(def) {
    const defaultValueFunc = typeof def === "function" ? def : () => def;
    return new ZodDefault({
      ...processCreateParams(this._def),
      innerType: this,
      defaultValue: defaultValueFunc,
      typeName: ZodFirstPartyTypeKind.ZodDefault
    });
  }
  brand() {
    return new ZodBranded({
      typeName: ZodFirstPartyTypeKind.ZodBranded,
      type: this,
      ...processCreateParams(this._def)
    });
  }
  catch(def) {
    const catchValueFunc = typeof def === "function" ? def : () => def;
    return new ZodCatch({
      ...processCreateParams(this._def),
      innerType: this,
      catchValue: catchValueFunc,
      typeName: ZodFirstPartyTypeKind.ZodCatch
    });
  }
  describe(description) {
    const This = this.constructor;
    return new This({
      ...this._def,
      description
    });
  }
  pipe(target) {
    return ZodPipeline.create(this, target);
  }
  readonly() {
    return ZodReadonly.create(this);
  }
  isOptional() {
    return this.safeParse(void 0).success;
  }
  isNullable() {
    return this.safeParse(null).success;
  }
};
var cuidRegex = /^c[^\s-]{8,}$/i;
var cuid2Regex = /^[0-9a-z]+$/;
var ulidRegex = /^[0-9A-HJKMNP-TV-Z]{26}$/i;
var uuidRegex = /^[0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12}$/i;
var nanoidRegex = /^[a-z0-9_-]{21}$/i;
var jwtRegex = /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]*$/;
var durationRegex = /^[-+]?P(?!$)(?:(?:[-+]?\d+Y)|(?:[-+]?\d+[.,]\d+Y$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:(?:[-+]?\d+W)|(?:[-+]?\d+[.,]\d+W$))?(?:(?:[-+]?\d+D)|(?:[-+]?\d+[.,]\d+D$))?(?:T(?=[\d+-])(?:(?:[-+]?\d+H)|(?:[-+]?\d+[.,]\d+H$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:[-+]?\d+(?:[.,]\d+)?S)?)??$/;
var emailRegex = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i;
var _emojiRegex = `^(\\p{Extended_Pictographic}|\\p{Emoji_Component})+$`;
var emojiRegex;
var ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv4CidrRegex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/(3[0-2]|[12]?[0-9])$/;
var ipv6Regex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))$/;
var ipv6CidrRegex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64Regex = /^([0-9a-zA-Z+/]{4})*(([0-9a-zA-Z+/]{2}==)|([0-9a-zA-Z+/]{3}=))?$/;
var base64urlRegex = /^([0-9a-zA-Z-_]{4})*(([0-9a-zA-Z-_]{2}(==)?)|([0-9a-zA-Z-_]{3}(=)?))?$/;
var dateRegexSource = `((\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-((0[13578]|1[02])-(0[1-9]|[12]\\d|3[01])|(0[469]|11)-(0[1-9]|[12]\\d|30)|(02)-(0[1-9]|1\\d|2[0-8])))`;
var dateRegex = new RegExp(`^${dateRegexSource}$`);
function timeRegexSource(args) {
  let secondsRegexSource = `[0-5]\\d`;
  if (args.precision) {
    secondsRegexSource = `${secondsRegexSource}\\.\\d{${args.precision}}`;
  } else if (args.precision == null) {
    secondsRegexSource = `${secondsRegexSource}(\\.\\d+)?`;
  }
  const secondsQuantifier = args.precision ? "+" : "?";
  return `([01]\\d|2[0-3]):[0-5]\\d(:${secondsRegexSource})${secondsQuantifier}`;
}
__name(timeRegexSource, "timeRegexSource");
function timeRegex(args) {
  return new RegExp(`^${timeRegexSource(args)}$`);
}
__name(timeRegex, "timeRegex");
function datetimeRegex(args) {
  let regex = `${dateRegexSource}T${timeRegexSource(args)}`;
  const opts = [];
  opts.push(args.local ? `Z?` : `Z`);
  if (args.offset)
    opts.push(`([+-]\\d{2}:?\\d{2})`);
  regex = `${regex}(${opts.join("|")})`;
  return new RegExp(`^${regex}$`);
}
__name(datetimeRegex, "datetimeRegex");
function isValidIP(ip, version) {
  if ((version === "v4" || !version) && ipv4Regex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6Regex.test(ip)) {
    return true;
  }
  return false;
}
__name(isValidIP, "isValidIP");
function isValidJWT(jwt, alg) {
  if (!jwtRegex.test(jwt))
    return false;
  try {
    const [header] = jwt.split(".");
    if (!header)
      return false;
    const base64 = header.replace(/-/g, "+").replace(/_/g, "/").padEnd(header.length + (4 - header.length % 4) % 4, "=");
    const decoded = JSON.parse(atob(base64));
    if (typeof decoded !== "object" || decoded === null)
      return false;
    if ("typ" in decoded && decoded?.typ !== "JWT")
      return false;
    if (!decoded.alg)
      return false;
    if (alg && decoded.alg !== alg)
      return false;
    return true;
  } catch {
    return false;
  }
}
__name(isValidJWT, "isValidJWT");
function isValidCidr(ip, version) {
  if ((version === "v4" || !version) && ipv4CidrRegex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6CidrRegex.test(ip)) {
    return true;
  }
  return false;
}
__name(isValidCidr, "isValidCidr");
var ZodString = class _ZodString extends ZodType {
  static {
    __name(this, "ZodString");
  }
  _parse(input) {
    if (this._def.coerce) {
      input.data = String(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.string) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.string,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    const status = new ParseStatus();
    let ctx = void 0;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        if (input.data.length < check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            minimum: check.value,
            type: "string",
            inclusive: true,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        if (input.data.length > check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            maximum: check.value,
            type: "string",
            inclusive: true,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "length") {
        const tooBig = input.data.length > check.value;
        const tooSmall = input.data.length < check.value;
        if (tooBig || tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          if (tooBig) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_big,
              maximum: check.value,
              type: "string",
              inclusive: true,
              exact: true,
              message: check.message
            });
          } else if (tooSmall) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_small,
              minimum: check.value,
              type: "string",
              inclusive: true,
              exact: true,
              message: check.message
            });
          }
          status.dirty();
        }
      } else if (check.kind === "email") {
        if (!emailRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "email",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "emoji") {
        if (!emojiRegex) {
          emojiRegex = new RegExp(_emojiRegex, "u");
        }
        if (!emojiRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "emoji",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "uuid") {
        if (!uuidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "uuid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "nanoid") {
        if (!nanoidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "nanoid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid") {
        if (!cuidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cuid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid2") {
        if (!cuid2Regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cuid2",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ulid") {
        if (!ulidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "ulid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "url") {
        try {
          new URL(input.data);
        } catch {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "url",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "regex") {
        check.regex.lastIndex = 0;
        const testResult = check.regex.test(input.data);
        if (!testResult) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "regex",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "trim") {
        input.data = input.data.trim();
      } else if (check.kind === "includes") {
        if (!input.data.includes(check.value, check.position)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { includes: check.value, position: check.position },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "toLowerCase") {
        input.data = input.data.toLowerCase();
      } else if (check.kind === "toUpperCase") {
        input.data = input.data.toUpperCase();
      } else if (check.kind === "startsWith") {
        if (!input.data.startsWith(check.value)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { startsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "endsWith") {
        if (!input.data.endsWith(check.value)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { endsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "datetime") {
        const regex = datetimeRegex(check);
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "datetime",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "date") {
        const regex = dateRegex;
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "date",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "time") {
        const regex = timeRegex(check);
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "time",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "duration") {
        if (!durationRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "duration",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ip") {
        if (!isValidIP(input.data, check.version)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "ip",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "jwt") {
        if (!isValidJWT(input.data, check.alg)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "jwt",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cidr") {
        if (!isValidCidr(input.data, check.version)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cidr",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64") {
        if (!base64Regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "base64",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64url") {
        if (!base64urlRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "base64url",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  _regex(regex, validation, message2) {
    return this.refinement((data) => regex.test(data), {
      validation,
      code: ZodIssueCode.invalid_string,
      ...errorUtil.errToObj(message2)
    });
  }
  _addCheck(check) {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  email(message2) {
    return this._addCheck({ kind: "email", ...errorUtil.errToObj(message2) });
  }
  url(message2) {
    return this._addCheck({ kind: "url", ...errorUtil.errToObj(message2) });
  }
  emoji(message2) {
    return this._addCheck({ kind: "emoji", ...errorUtil.errToObj(message2) });
  }
  uuid(message2) {
    return this._addCheck({ kind: "uuid", ...errorUtil.errToObj(message2) });
  }
  nanoid(message2) {
    return this._addCheck({ kind: "nanoid", ...errorUtil.errToObj(message2) });
  }
  cuid(message2) {
    return this._addCheck({ kind: "cuid", ...errorUtil.errToObj(message2) });
  }
  cuid2(message2) {
    return this._addCheck({ kind: "cuid2", ...errorUtil.errToObj(message2) });
  }
  ulid(message2) {
    return this._addCheck({ kind: "ulid", ...errorUtil.errToObj(message2) });
  }
  base64(message2) {
    return this._addCheck({ kind: "base64", ...errorUtil.errToObj(message2) });
  }
  base64url(message2) {
    return this._addCheck({
      kind: "base64url",
      ...errorUtil.errToObj(message2)
    });
  }
  jwt(options) {
    return this._addCheck({ kind: "jwt", ...errorUtil.errToObj(options) });
  }
  ip(options) {
    return this._addCheck({ kind: "ip", ...errorUtil.errToObj(options) });
  }
  cidr(options) {
    return this._addCheck({ kind: "cidr", ...errorUtil.errToObj(options) });
  }
  datetime(options) {
    if (typeof options === "string") {
      return this._addCheck({
        kind: "datetime",
        precision: null,
        offset: false,
        local: false,
        message: options
      });
    }
    return this._addCheck({
      kind: "datetime",
      precision: typeof options?.precision === "undefined" ? null : options?.precision,
      offset: options?.offset ?? false,
      local: options?.local ?? false,
      ...errorUtil.errToObj(options?.message)
    });
  }
  date(message2) {
    return this._addCheck({ kind: "date", message: message2 });
  }
  time(options) {
    if (typeof options === "string") {
      return this._addCheck({
        kind: "time",
        precision: null,
        message: options
      });
    }
    return this._addCheck({
      kind: "time",
      precision: typeof options?.precision === "undefined" ? null : options?.precision,
      ...errorUtil.errToObj(options?.message)
    });
  }
  duration(message2) {
    return this._addCheck({ kind: "duration", ...errorUtil.errToObj(message2) });
  }
  regex(regex, message2) {
    return this._addCheck({
      kind: "regex",
      regex,
      ...errorUtil.errToObj(message2)
    });
  }
  includes(value, options) {
    return this._addCheck({
      kind: "includes",
      value,
      position: options?.position,
      ...errorUtil.errToObj(options?.message)
    });
  }
  startsWith(value, message2) {
    return this._addCheck({
      kind: "startsWith",
      value,
      ...errorUtil.errToObj(message2)
    });
  }
  endsWith(value, message2) {
    return this._addCheck({
      kind: "endsWith",
      value,
      ...errorUtil.errToObj(message2)
    });
  }
  min(minLength, message2) {
    return this._addCheck({
      kind: "min",
      value: minLength,
      ...errorUtil.errToObj(message2)
    });
  }
  max(maxLength, message2) {
    return this._addCheck({
      kind: "max",
      value: maxLength,
      ...errorUtil.errToObj(message2)
    });
  }
  length(len, message2) {
    return this._addCheck({
      kind: "length",
      value: len,
      ...errorUtil.errToObj(message2)
    });
  }
  /**
   * Equivalent to `.min(1)`
   */
  nonempty(message2) {
    return this.min(1, errorUtil.errToObj(message2));
  }
  trim() {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "trim" }]
    });
  }
  toLowerCase() {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "toLowerCase" }]
    });
  }
  toUpperCase() {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "toUpperCase" }]
    });
  }
  get isDatetime() {
    return !!this._def.checks.find((ch) => ch.kind === "datetime");
  }
  get isDate() {
    return !!this._def.checks.find((ch) => ch.kind === "date");
  }
  get isTime() {
    return !!this._def.checks.find((ch) => ch.kind === "time");
  }
  get isDuration() {
    return !!this._def.checks.find((ch) => ch.kind === "duration");
  }
  get isEmail() {
    return !!this._def.checks.find((ch) => ch.kind === "email");
  }
  get isURL() {
    return !!this._def.checks.find((ch) => ch.kind === "url");
  }
  get isEmoji() {
    return !!this._def.checks.find((ch) => ch.kind === "emoji");
  }
  get isUUID() {
    return !!this._def.checks.find((ch) => ch.kind === "uuid");
  }
  get isNANOID() {
    return !!this._def.checks.find((ch) => ch.kind === "nanoid");
  }
  get isCUID() {
    return !!this._def.checks.find((ch) => ch.kind === "cuid");
  }
  get isCUID2() {
    return !!this._def.checks.find((ch) => ch.kind === "cuid2");
  }
  get isULID() {
    return !!this._def.checks.find((ch) => ch.kind === "ulid");
  }
  get isIP() {
    return !!this._def.checks.find((ch) => ch.kind === "ip");
  }
  get isCIDR() {
    return !!this._def.checks.find((ch) => ch.kind === "cidr");
  }
  get isBase64() {
    return !!this._def.checks.find((ch) => ch.kind === "base64");
  }
  get isBase64url() {
    return !!this._def.checks.find((ch) => ch.kind === "base64url");
  }
  get minLength() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxLength() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
};
ZodString.create = (params) => {
  return new ZodString({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodString,
    coerce: params?.coerce ?? false,
    ...processCreateParams(params)
  });
};
function floatSafeRemainder(val, step) {
  const valDecCount = (val.toString().split(".")[1] || "").length;
  const stepDecCount = (step.toString().split(".")[1] || "").length;
  const decCount = valDecCount > stepDecCount ? valDecCount : stepDecCount;
  const valInt = Number.parseInt(val.toFixed(decCount).replace(".", ""));
  const stepInt = Number.parseInt(step.toFixed(decCount).replace(".", ""));
  return valInt % stepInt / 10 ** decCount;
}
__name(floatSafeRemainder, "floatSafeRemainder");
var ZodNumber = class _ZodNumber extends ZodType {
  static {
    __name(this, "ZodNumber");
  }
  constructor() {
    super(...arguments);
    this.min = this.gte;
    this.max = this.lte;
    this.step = this.multipleOf;
  }
  _parse(input) {
    if (this._def.coerce) {
      input.data = Number(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.number) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.number,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    let ctx = void 0;
    const status = new ParseStatus();
    for (const check of this._def.checks) {
      if (check.kind === "int") {
        if (!util.isInteger(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: "integer",
            received: "float",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "min") {
        const tooSmall = check.inclusive ? input.data < check.value : input.data <= check.value;
        if (tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            minimum: check.value,
            type: "number",
            inclusive: check.inclusive,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        const tooBig = check.inclusive ? input.data > check.value : input.data >= check.value;
        if (tooBig) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            maximum: check.value,
            type: "number",
            inclusive: check.inclusive,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "multipleOf") {
        if (floatSafeRemainder(input.data, check.value) !== 0) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_multiple_of,
            multipleOf: check.value,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "finite") {
        if (!Number.isFinite(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_finite,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  gte(value, message2) {
    return this.setLimit("min", value, true, errorUtil.toString(message2));
  }
  gt(value, message2) {
    return this.setLimit("min", value, false, errorUtil.toString(message2));
  }
  lte(value, message2) {
    return this.setLimit("max", value, true, errorUtil.toString(message2));
  }
  lt(value, message2) {
    return this.setLimit("max", value, false, errorUtil.toString(message2));
  }
  setLimit(kind, value, inclusive, message2) {
    return new _ZodNumber({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil.toString(message2)
        }
      ]
    });
  }
  _addCheck(check) {
    return new _ZodNumber({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  int(message2) {
    return this._addCheck({
      kind: "int",
      message: errorUtil.toString(message2)
    });
  }
  positive(message2) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: false,
      message: errorUtil.toString(message2)
    });
  }
  negative(message2) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: false,
      message: errorUtil.toString(message2)
    });
  }
  nonpositive(message2) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: true,
      message: errorUtil.toString(message2)
    });
  }
  nonnegative(message2) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: true,
      message: errorUtil.toString(message2)
    });
  }
  multipleOf(value, message2) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil.toString(message2)
    });
  }
  finite(message2) {
    return this._addCheck({
      kind: "finite",
      message: errorUtil.toString(message2)
    });
  }
  safe(message2) {
    return this._addCheck({
      kind: "min",
      inclusive: true,
      value: Number.MIN_SAFE_INTEGER,
      message: errorUtil.toString(message2)
    })._addCheck({
      kind: "max",
      inclusive: true,
      value: Number.MAX_SAFE_INTEGER,
      message: errorUtil.toString(message2)
    });
  }
  get minValue() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxValue() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
  get isInt() {
    return !!this._def.checks.find((ch) => ch.kind === "int" || ch.kind === "multipleOf" && util.isInteger(ch.value));
  }
  get isFinite() {
    let max = null;
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "finite" || ch.kind === "int" || ch.kind === "multipleOf") {
        return true;
      } else if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      } else if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return Number.isFinite(min) && Number.isFinite(max);
  }
};
ZodNumber.create = (params) => {
  return new ZodNumber({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodNumber,
    coerce: params?.coerce || false,
    ...processCreateParams(params)
  });
};
var ZodBigInt = class _ZodBigInt extends ZodType {
  static {
    __name(this, "ZodBigInt");
  }
  constructor() {
    super(...arguments);
    this.min = this.gte;
    this.max = this.lte;
  }
  _parse(input) {
    if (this._def.coerce) {
      try {
        input.data = BigInt(input.data);
      } catch {
        return this._getInvalidInput(input);
      }
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.bigint) {
      return this._getInvalidInput(input);
    }
    let ctx = void 0;
    const status = new ParseStatus();
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        const tooSmall = check.inclusive ? input.data < check.value : input.data <= check.value;
        if (tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            type: "bigint",
            minimum: check.value,
            inclusive: check.inclusive,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        const tooBig = check.inclusive ? input.data > check.value : input.data >= check.value;
        if (tooBig) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            type: "bigint",
            maximum: check.value,
            inclusive: check.inclusive,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "multipleOf") {
        if (input.data % check.value !== BigInt(0)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_multiple_of,
            multipleOf: check.value,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  _getInvalidInput(input) {
    const ctx = this._getOrReturnCtx(input);
    addIssueToContext(ctx, {
      code: ZodIssueCode.invalid_type,
      expected: ZodParsedType.bigint,
      received: ctx.parsedType
    });
    return INVALID;
  }
  gte(value, message2) {
    return this.setLimit("min", value, true, errorUtil.toString(message2));
  }
  gt(value, message2) {
    return this.setLimit("min", value, false, errorUtil.toString(message2));
  }
  lte(value, message2) {
    return this.setLimit("max", value, true, errorUtil.toString(message2));
  }
  lt(value, message2) {
    return this.setLimit("max", value, false, errorUtil.toString(message2));
  }
  setLimit(kind, value, inclusive, message2) {
    return new _ZodBigInt({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil.toString(message2)
        }
      ]
    });
  }
  _addCheck(check) {
    return new _ZodBigInt({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  positive(message2) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil.toString(message2)
    });
  }
  negative(message2) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil.toString(message2)
    });
  }
  nonpositive(message2) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil.toString(message2)
    });
  }
  nonnegative(message2) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil.toString(message2)
    });
  }
  multipleOf(value, message2) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil.toString(message2)
    });
  }
  get minValue() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxValue() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
};
ZodBigInt.create = (params) => {
  return new ZodBigInt({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodBigInt,
    coerce: params?.coerce ?? false,
    ...processCreateParams(params)
  });
};
var ZodBoolean = class extends ZodType {
  static {
    __name(this, "ZodBoolean");
  }
  _parse(input) {
    if (this._def.coerce) {
      input.data = Boolean(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.boolean) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.boolean,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodBoolean.create = (params) => {
  return new ZodBoolean({
    typeName: ZodFirstPartyTypeKind.ZodBoolean,
    coerce: params?.coerce || false,
    ...processCreateParams(params)
  });
};
var ZodDate = class _ZodDate extends ZodType {
  static {
    __name(this, "ZodDate");
  }
  _parse(input) {
    if (this._def.coerce) {
      input.data = new Date(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.date) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.date,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    if (Number.isNaN(input.data.getTime())) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_date
      });
      return INVALID;
    }
    const status = new ParseStatus();
    let ctx = void 0;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        if (input.data.getTime() < check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            message: check.message,
            inclusive: true,
            exact: false,
            minimum: check.value,
            type: "date"
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        if (input.data.getTime() > check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            message: check.message,
            inclusive: true,
            exact: false,
            maximum: check.value,
            type: "date"
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return {
      status: status.value,
      value: new Date(input.data.getTime())
    };
  }
  _addCheck(check) {
    return new _ZodDate({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  min(minDate, message2) {
    return this._addCheck({
      kind: "min",
      value: minDate.getTime(),
      message: errorUtil.toString(message2)
    });
  }
  max(maxDate, message2) {
    return this._addCheck({
      kind: "max",
      value: maxDate.getTime(),
      message: errorUtil.toString(message2)
    });
  }
  get minDate() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min != null ? new Date(min) : null;
  }
  get maxDate() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max != null ? new Date(max) : null;
  }
};
ZodDate.create = (params) => {
  return new ZodDate({
    checks: [],
    coerce: params?.coerce || false,
    typeName: ZodFirstPartyTypeKind.ZodDate,
    ...processCreateParams(params)
  });
};
var ZodSymbol = class extends ZodType {
  static {
    __name(this, "ZodSymbol");
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.symbol) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.symbol,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodSymbol.create = (params) => {
  return new ZodSymbol({
    typeName: ZodFirstPartyTypeKind.ZodSymbol,
    ...processCreateParams(params)
  });
};
var ZodUndefined = class extends ZodType {
  static {
    __name(this, "ZodUndefined");
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.undefined) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.undefined,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodUndefined.create = (params) => {
  return new ZodUndefined({
    typeName: ZodFirstPartyTypeKind.ZodUndefined,
    ...processCreateParams(params)
  });
};
var ZodNull = class extends ZodType {
  static {
    __name(this, "ZodNull");
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.null) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.null,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodNull.create = (params) => {
  return new ZodNull({
    typeName: ZodFirstPartyTypeKind.ZodNull,
    ...processCreateParams(params)
  });
};
var ZodAny = class extends ZodType {
  static {
    __name(this, "ZodAny");
  }
  constructor() {
    super(...arguments);
    this._any = true;
  }
  _parse(input) {
    return OK(input.data);
  }
};
ZodAny.create = (params) => {
  return new ZodAny({
    typeName: ZodFirstPartyTypeKind.ZodAny,
    ...processCreateParams(params)
  });
};
var ZodUnknown = class extends ZodType {
  static {
    __name(this, "ZodUnknown");
  }
  constructor() {
    super(...arguments);
    this._unknown = true;
  }
  _parse(input) {
    return OK(input.data);
  }
};
ZodUnknown.create = (params) => {
  return new ZodUnknown({
    typeName: ZodFirstPartyTypeKind.ZodUnknown,
    ...processCreateParams(params)
  });
};
var ZodNever = class extends ZodType {
  static {
    __name(this, "ZodNever");
  }
  _parse(input) {
    const ctx = this._getOrReturnCtx(input);
    addIssueToContext(ctx, {
      code: ZodIssueCode.invalid_type,
      expected: ZodParsedType.never,
      received: ctx.parsedType
    });
    return INVALID;
  }
};
ZodNever.create = (params) => {
  return new ZodNever({
    typeName: ZodFirstPartyTypeKind.ZodNever,
    ...processCreateParams(params)
  });
};
var ZodVoid = class extends ZodType {
  static {
    __name(this, "ZodVoid");
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.undefined) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.void,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodVoid.create = (params) => {
  return new ZodVoid({
    typeName: ZodFirstPartyTypeKind.ZodVoid,
    ...processCreateParams(params)
  });
};
var ZodArray = class _ZodArray extends ZodType {
  static {
    __name(this, "ZodArray");
  }
  _parse(input) {
    const { ctx, status } = this._processInputParams(input);
    const def = this._def;
    if (ctx.parsedType !== ZodParsedType.array) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.array,
        received: ctx.parsedType
      });
      return INVALID;
    }
    if (def.exactLength !== null) {
      const tooBig = ctx.data.length > def.exactLength.value;
      const tooSmall = ctx.data.length < def.exactLength.value;
      if (tooBig || tooSmall) {
        addIssueToContext(ctx, {
          code: tooBig ? ZodIssueCode.too_big : ZodIssueCode.too_small,
          minimum: tooSmall ? def.exactLength.value : void 0,
          maximum: tooBig ? def.exactLength.value : void 0,
          type: "array",
          inclusive: true,
          exact: true,
          message: def.exactLength.message
        });
        status.dirty();
      }
    }
    if (def.minLength !== null) {
      if (ctx.data.length < def.minLength.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_small,
          minimum: def.minLength.value,
          type: "array",
          inclusive: true,
          exact: false,
          message: def.minLength.message
        });
        status.dirty();
      }
    }
    if (def.maxLength !== null) {
      if (ctx.data.length > def.maxLength.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_big,
          maximum: def.maxLength.value,
          type: "array",
          inclusive: true,
          exact: false,
          message: def.maxLength.message
        });
        status.dirty();
      }
    }
    if (ctx.common.async) {
      return Promise.all([...ctx.data].map((item, i) => {
        return def.type._parseAsync(new ParseInputLazyPath(ctx, item, ctx.path, i));
      })).then((result2) => {
        return ParseStatus.mergeArray(status, result2);
      });
    }
    const result = [...ctx.data].map((item, i) => {
      return def.type._parseSync(new ParseInputLazyPath(ctx, item, ctx.path, i));
    });
    return ParseStatus.mergeArray(status, result);
  }
  get element() {
    return this._def.type;
  }
  min(minLength, message2) {
    return new _ZodArray({
      ...this._def,
      minLength: { value: minLength, message: errorUtil.toString(message2) }
    });
  }
  max(maxLength, message2) {
    return new _ZodArray({
      ...this._def,
      maxLength: { value: maxLength, message: errorUtil.toString(message2) }
    });
  }
  length(len, message2) {
    return new _ZodArray({
      ...this._def,
      exactLength: { value: len, message: errorUtil.toString(message2) }
    });
  }
  nonempty(message2) {
    return this.min(1, message2);
  }
};
ZodArray.create = (schema, params) => {
  return new ZodArray({
    type: schema,
    minLength: null,
    maxLength: null,
    exactLength: null,
    typeName: ZodFirstPartyTypeKind.ZodArray,
    ...processCreateParams(params)
  });
};
function deepPartialify(schema) {
  if (schema instanceof ZodObject) {
    const newShape = {};
    for (const key in schema.shape) {
      const fieldSchema = schema.shape[key];
      newShape[key] = ZodOptional.create(deepPartialify(fieldSchema));
    }
    return new ZodObject({
      ...schema._def,
      shape: /* @__PURE__ */ __name(() => newShape, "shape")
    });
  } else if (schema instanceof ZodArray) {
    return new ZodArray({
      ...schema._def,
      type: deepPartialify(schema.element)
    });
  } else if (schema instanceof ZodOptional) {
    return ZodOptional.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodNullable) {
    return ZodNullable.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodTuple) {
    return ZodTuple.create(schema.items.map((item) => deepPartialify(item)));
  } else {
    return schema;
  }
}
__name(deepPartialify, "deepPartialify");
var ZodObject = class _ZodObject extends ZodType {
  static {
    __name(this, "ZodObject");
  }
  constructor() {
    super(...arguments);
    this._cached = null;
    this.nonstrict = this.passthrough;
    this.augment = this.extend;
  }
  _getCached() {
    if (this._cached !== null)
      return this._cached;
    const shape = this._def.shape();
    const keys = util.objectKeys(shape);
    this._cached = { shape, keys };
    return this._cached;
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.object) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    const { status, ctx } = this._processInputParams(input);
    const { shape, keys: shapeKeys } = this._getCached();
    const extraKeys = [];
    if (!(this._def.catchall instanceof ZodNever && this._def.unknownKeys === "strip")) {
      for (const key in ctx.data) {
        if (!shapeKeys.includes(key)) {
          extraKeys.push(key);
        }
      }
    }
    const pairs = [];
    for (const key of shapeKeys) {
      const keyValidator = shape[key];
      const value = ctx.data[key];
      pairs.push({
        key: { status: "valid", value: key },
        value: keyValidator._parse(new ParseInputLazyPath(ctx, value, ctx.path, key)),
        alwaysSet: key in ctx.data
      });
    }
    if (this._def.catchall instanceof ZodNever) {
      const unknownKeys = this._def.unknownKeys;
      if (unknownKeys === "passthrough") {
        for (const key of extraKeys) {
          pairs.push({
            key: { status: "valid", value: key },
            value: { status: "valid", value: ctx.data[key] }
          });
        }
      } else if (unknownKeys === "strict") {
        if (extraKeys.length > 0) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.unrecognized_keys,
            keys: extraKeys
          });
          status.dirty();
        }
      } else if (unknownKeys === "strip") {
      } else {
        throw new Error(`Internal ZodObject error: invalid unknownKeys value.`);
      }
    } else {
      const catchall = this._def.catchall;
      for (const key of extraKeys) {
        const value = ctx.data[key];
        pairs.push({
          key: { status: "valid", value: key },
          value: catchall._parse(
            new ParseInputLazyPath(ctx, value, ctx.path, key)
            //, ctx.child(key), value, getParsedType(value)
          ),
          alwaysSet: key in ctx.data
        });
      }
    }
    if (ctx.common.async) {
      return Promise.resolve().then(async () => {
        const syncPairs = [];
        for (const pair of pairs) {
          const key = await pair.key;
          const value = await pair.value;
          syncPairs.push({
            key,
            value,
            alwaysSet: pair.alwaysSet
          });
        }
        return syncPairs;
      }).then((syncPairs) => {
        return ParseStatus.mergeObjectSync(status, syncPairs);
      });
    } else {
      return ParseStatus.mergeObjectSync(status, pairs);
    }
  }
  get shape() {
    return this._def.shape();
  }
  strict(message2) {
    errorUtil.errToObj;
    return new _ZodObject({
      ...this._def,
      unknownKeys: "strict",
      ...message2 !== void 0 ? {
        errorMap: /* @__PURE__ */ __name((issue, ctx) => {
          const defaultError = this._def.errorMap?.(issue, ctx).message ?? ctx.defaultError;
          if (issue.code === "unrecognized_keys")
            return {
              message: errorUtil.errToObj(message2).message ?? defaultError
            };
          return {
            message: defaultError
          };
        }, "errorMap")
      } : {}
    });
  }
  strip() {
    return new _ZodObject({
      ...this._def,
      unknownKeys: "strip"
    });
  }
  passthrough() {
    return new _ZodObject({
      ...this._def,
      unknownKeys: "passthrough"
    });
  }
  // const AugmentFactory =
  //   <Def extends ZodObjectDef>(def: Def) =>
  //   <Augmentation extends ZodRawShape>(
  //     augmentation: Augmentation
  //   ): ZodObject<
  //     extendShape<ReturnType<Def["shape"]>, Augmentation>,
  //     Def["unknownKeys"],
  //     Def["catchall"]
  //   > => {
  //     return new ZodObject({
  //       ...def,
  //       shape: () => ({
  //         ...def.shape(),
  //         ...augmentation,
  //       }),
  //     }) as any;
  //   };
  extend(augmentation) {
    return new _ZodObject({
      ...this._def,
      shape: /* @__PURE__ */ __name(() => ({
        ...this._def.shape(),
        ...augmentation
      }), "shape")
    });
  }
  /**
   * Prior to zod@1.0.12 there was a bug in the
   * inferred type of merged objects. Please
   * upgrade if you are experiencing issues.
   */
  merge(merging) {
    const merged = new _ZodObject({
      unknownKeys: merging._def.unknownKeys,
      catchall: merging._def.catchall,
      shape: /* @__PURE__ */ __name(() => ({
        ...this._def.shape(),
        ...merging._def.shape()
      }), "shape"),
      typeName: ZodFirstPartyTypeKind.ZodObject
    });
    return merged;
  }
  // merge<
  //   Incoming extends AnyZodObject,
  //   Augmentation extends Incoming["shape"],
  //   NewOutput extends {
  //     [k in keyof Augmentation | keyof Output]: k extends keyof Augmentation
  //       ? Augmentation[k]["_output"]
  //       : k extends keyof Output
  //       ? Output[k]
  //       : never;
  //   },
  //   NewInput extends {
  //     [k in keyof Augmentation | keyof Input]: k extends keyof Augmentation
  //       ? Augmentation[k]["_input"]
  //       : k extends keyof Input
  //       ? Input[k]
  //       : never;
  //   }
  // >(
  //   merging: Incoming
  // ): ZodObject<
  //   extendShape<T, ReturnType<Incoming["_def"]["shape"]>>,
  //   Incoming["_def"]["unknownKeys"],
  //   Incoming["_def"]["catchall"],
  //   NewOutput,
  //   NewInput
  // > {
  //   const merged: any = new ZodObject({
  //     unknownKeys: merging._def.unknownKeys,
  //     catchall: merging._def.catchall,
  //     shape: () =>
  //       objectUtil.mergeShapes(this._def.shape(), merging._def.shape()),
  //     typeName: ZodFirstPartyTypeKind.ZodObject,
  //   }) as any;
  //   return merged;
  // }
  setKey(key, schema) {
    return this.augment({ [key]: schema });
  }
  // merge<Incoming extends AnyZodObject>(
  //   merging: Incoming
  // ): //ZodObject<T & Incoming["_shape"], UnknownKeys, Catchall> = (merging) => {
  // ZodObject<
  //   extendShape<T, ReturnType<Incoming["_def"]["shape"]>>,
  //   Incoming["_def"]["unknownKeys"],
  //   Incoming["_def"]["catchall"]
  // > {
  //   // const mergedShape = objectUtil.mergeShapes(
  //   //   this._def.shape(),
  //   //   merging._def.shape()
  //   // );
  //   const merged: any = new ZodObject({
  //     unknownKeys: merging._def.unknownKeys,
  //     catchall: merging._def.catchall,
  //     shape: () =>
  //       objectUtil.mergeShapes(this._def.shape(), merging._def.shape()),
  //     typeName: ZodFirstPartyTypeKind.ZodObject,
  //   }) as any;
  //   return merged;
  // }
  catchall(index) {
    return new _ZodObject({
      ...this._def,
      catchall: index
    });
  }
  pick(mask) {
    const shape = {};
    for (const key of util.objectKeys(mask)) {
      if (mask[key] && this.shape[key]) {
        shape[key] = this.shape[key];
      }
    }
    return new _ZodObject({
      ...this._def,
      shape: /* @__PURE__ */ __name(() => shape, "shape")
    });
  }
  omit(mask) {
    const shape = {};
    for (const key of util.objectKeys(this.shape)) {
      if (!mask[key]) {
        shape[key] = this.shape[key];
      }
    }
    return new _ZodObject({
      ...this._def,
      shape: /* @__PURE__ */ __name(() => shape, "shape")
    });
  }
  /**
   * @deprecated
   */
  deepPartial() {
    return deepPartialify(this);
  }
  partial(mask) {
    const newShape = {};
    for (const key of util.objectKeys(this.shape)) {
      const fieldSchema = this.shape[key];
      if (mask && !mask[key]) {
        newShape[key] = fieldSchema;
      } else {
        newShape[key] = fieldSchema.optional();
      }
    }
    return new _ZodObject({
      ...this._def,
      shape: /* @__PURE__ */ __name(() => newShape, "shape")
    });
  }
  required(mask) {
    const newShape = {};
    for (const key of util.objectKeys(this.shape)) {
      if (mask && !mask[key]) {
        newShape[key] = this.shape[key];
      } else {
        const fieldSchema = this.shape[key];
        let newField = fieldSchema;
        while (newField instanceof ZodOptional) {
          newField = newField._def.innerType;
        }
        newShape[key] = newField;
      }
    }
    return new _ZodObject({
      ...this._def,
      shape: /* @__PURE__ */ __name(() => newShape, "shape")
    });
  }
  keyof() {
    return createZodEnum(util.objectKeys(this.shape));
  }
};
ZodObject.create = (shape, params) => {
  return new ZodObject({
    shape: /* @__PURE__ */ __name(() => shape, "shape"),
    unknownKeys: "strip",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
ZodObject.strictCreate = (shape, params) => {
  return new ZodObject({
    shape: /* @__PURE__ */ __name(() => shape, "shape"),
    unknownKeys: "strict",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
ZodObject.lazycreate = (shape, params) => {
  return new ZodObject({
    shape,
    unknownKeys: "strip",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
var ZodUnion = class extends ZodType {
  static {
    __name(this, "ZodUnion");
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const options = this._def.options;
    function handleResults(results) {
      for (const result of results) {
        if (result.result.status === "valid") {
          return result.result;
        }
      }
      for (const result of results) {
        if (result.result.status === "dirty") {
          ctx.common.issues.push(...result.ctx.common.issues);
          return result.result;
        }
      }
      const unionErrors = results.map((result) => new ZodError(result.ctx.common.issues));
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union,
        unionErrors
      });
      return INVALID;
    }
    __name(handleResults, "handleResults");
    if (ctx.common.async) {
      return Promise.all(options.map(async (option) => {
        const childCtx = {
          ...ctx,
          common: {
            ...ctx.common,
            issues: []
          },
          parent: null
        };
        return {
          result: await option._parseAsync({
            data: ctx.data,
            path: ctx.path,
            parent: childCtx
          }),
          ctx: childCtx
        };
      })).then(handleResults);
    } else {
      let dirty = void 0;
      const issues = [];
      for (const option of options) {
        const childCtx = {
          ...ctx,
          common: {
            ...ctx.common,
            issues: []
          },
          parent: null
        };
        const result = option._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: childCtx
        });
        if (result.status === "valid") {
          return result;
        } else if (result.status === "dirty" && !dirty) {
          dirty = { result, ctx: childCtx };
        }
        if (childCtx.common.issues.length) {
          issues.push(childCtx.common.issues);
        }
      }
      if (dirty) {
        ctx.common.issues.push(...dirty.ctx.common.issues);
        return dirty.result;
      }
      const unionErrors = issues.map((issues2) => new ZodError(issues2));
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union,
        unionErrors
      });
      return INVALID;
    }
  }
  get options() {
    return this._def.options;
  }
};
ZodUnion.create = (types2, params) => {
  return new ZodUnion({
    options: types2,
    typeName: ZodFirstPartyTypeKind.ZodUnion,
    ...processCreateParams(params)
  });
};
var getDiscriminator = /* @__PURE__ */ __name((type) => {
  if (type instanceof ZodLazy) {
    return getDiscriminator(type.schema);
  } else if (type instanceof ZodEffects) {
    return getDiscriminator(type.innerType());
  } else if (type instanceof ZodLiteral) {
    return [type.value];
  } else if (type instanceof ZodEnum) {
    return type.options;
  } else if (type instanceof ZodNativeEnum) {
    return util.objectValues(type.enum);
  } else if (type instanceof ZodDefault) {
    return getDiscriminator(type._def.innerType);
  } else if (type instanceof ZodUndefined) {
    return [void 0];
  } else if (type instanceof ZodNull) {
    return [null];
  } else if (type instanceof ZodOptional) {
    return [void 0, ...getDiscriminator(type.unwrap())];
  } else if (type instanceof ZodNullable) {
    return [null, ...getDiscriminator(type.unwrap())];
  } else if (type instanceof ZodBranded) {
    return getDiscriminator(type.unwrap());
  } else if (type instanceof ZodReadonly) {
    return getDiscriminator(type.unwrap());
  } else if (type instanceof ZodCatch) {
    return getDiscriminator(type._def.innerType);
  } else {
    return [];
  }
}, "getDiscriminator");
var ZodDiscriminatedUnion = class _ZodDiscriminatedUnion extends ZodType {
  static {
    __name(this, "ZodDiscriminatedUnion");
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.object) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const discriminator = this.discriminator;
    const discriminatorValue = ctx.data[discriminator];
    const option = this.optionsMap.get(discriminatorValue);
    if (!option) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union_discriminator,
        options: Array.from(this.optionsMap.keys()),
        path: [discriminator]
      });
      return INVALID;
    }
    if (ctx.common.async) {
      return option._parseAsync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
    } else {
      return option._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
    }
  }
  get discriminator() {
    return this._def.discriminator;
  }
  get options() {
    return this._def.options;
  }
  get optionsMap() {
    return this._def.optionsMap;
  }
  /**
   * The constructor of the discriminated union schema. Its behaviour is very similar to that of the normal z.union() constructor.
   * However, it only allows a union of objects, all of which need to share a discriminator property. This property must
   * have a different value for each object in the union.
   * @param discriminator the name of the discriminator property
   * @param types an array of object schemas
   * @param params
   */
  static create(discriminator, options, params) {
    const optionsMap = /* @__PURE__ */ new Map();
    for (const type of options) {
      const discriminatorValues = getDiscriminator(type.shape[discriminator]);
      if (!discriminatorValues.length) {
        throw new Error(`A discriminator value for key \`${discriminator}\` could not be extracted from all schema options`);
      }
      for (const value of discriminatorValues) {
        if (optionsMap.has(value)) {
          throw new Error(`Discriminator property ${String(discriminator)} has duplicate value ${String(value)}`);
        }
        optionsMap.set(value, type);
      }
    }
    return new _ZodDiscriminatedUnion({
      typeName: ZodFirstPartyTypeKind.ZodDiscriminatedUnion,
      discriminator,
      options,
      optionsMap,
      ...processCreateParams(params)
    });
  }
};
function mergeValues(a, b2) {
  const aType = getParsedType(a);
  const bType = getParsedType(b2);
  if (a === b2) {
    return { valid: true, data: a };
  } else if (aType === ZodParsedType.object && bType === ZodParsedType.object) {
    const bKeys = util.objectKeys(b2);
    const sharedKeys = util.objectKeys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b2 };
    for (const key of sharedKeys) {
      const sharedValue = mergeValues(a[key], b2[key]);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  } else if (aType === ZodParsedType.array && bType === ZodParsedType.array) {
    if (a.length !== b2.length) {
      return { valid: false };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b2[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  } else if (aType === ZodParsedType.date && bType === ZodParsedType.date && +a === +b2) {
    return { valid: true, data: a };
  } else {
    return { valid: false };
  }
}
__name(mergeValues, "mergeValues");
var ZodIntersection = class extends ZodType {
  static {
    __name(this, "ZodIntersection");
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    const handleParsed = /* @__PURE__ */ __name((parsedLeft, parsedRight) => {
      if (isAborted(parsedLeft) || isAborted(parsedRight)) {
        return INVALID;
      }
      const merged = mergeValues(parsedLeft.value, parsedRight.value);
      if (!merged.valid) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_intersection_types
        });
        return INVALID;
      }
      if (isDirty(parsedLeft) || isDirty(parsedRight)) {
        status.dirty();
      }
      return { status: status.value, value: merged.data };
    }, "handleParsed");
    if (ctx.common.async) {
      return Promise.all([
        this._def.left._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        }),
        this._def.right._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        })
      ]).then(([left, right]) => handleParsed(left, right));
    } else {
      return handleParsed(this._def.left._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      }), this._def.right._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      }));
    }
  }
};
ZodIntersection.create = (left, right, params) => {
  return new ZodIntersection({
    left,
    right,
    typeName: ZodFirstPartyTypeKind.ZodIntersection,
    ...processCreateParams(params)
  });
};
var ZodTuple = class _ZodTuple extends ZodType {
  static {
    __name(this, "ZodTuple");
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.array) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.array,
        received: ctx.parsedType
      });
      return INVALID;
    }
    if (ctx.data.length < this._def.items.length) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.too_small,
        minimum: this._def.items.length,
        inclusive: true,
        exact: false,
        type: "array"
      });
      return INVALID;
    }
    const rest = this._def.rest;
    if (!rest && ctx.data.length > this._def.items.length) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.too_big,
        maximum: this._def.items.length,
        inclusive: true,
        exact: false,
        type: "array"
      });
      status.dirty();
    }
    const items = [...ctx.data].map((item, itemIndex) => {
      const schema = this._def.items[itemIndex] || this._def.rest;
      if (!schema)
        return null;
      return schema._parse(new ParseInputLazyPath(ctx, item, ctx.path, itemIndex));
    }).filter((x) => !!x);
    if (ctx.common.async) {
      return Promise.all(items).then((results) => {
        return ParseStatus.mergeArray(status, results);
      });
    } else {
      return ParseStatus.mergeArray(status, items);
    }
  }
  get items() {
    return this._def.items;
  }
  rest(rest) {
    return new _ZodTuple({
      ...this._def,
      rest
    });
  }
};
ZodTuple.create = (schemas, params) => {
  if (!Array.isArray(schemas)) {
    throw new Error("You must pass an array of schemas to z.tuple([ ... ])");
  }
  return new ZodTuple({
    items: schemas,
    typeName: ZodFirstPartyTypeKind.ZodTuple,
    rest: null,
    ...processCreateParams(params)
  });
};
var ZodRecord = class _ZodRecord extends ZodType {
  static {
    __name(this, "ZodRecord");
  }
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.object) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const pairs = [];
    const keyType = this._def.keyType;
    const valueType = this._def.valueType;
    for (const key in ctx.data) {
      pairs.push({
        key: keyType._parse(new ParseInputLazyPath(ctx, key, ctx.path, key)),
        value: valueType._parse(new ParseInputLazyPath(ctx, ctx.data[key], ctx.path, key)),
        alwaysSet: key in ctx.data
      });
    }
    if (ctx.common.async) {
      return ParseStatus.mergeObjectAsync(status, pairs);
    } else {
      return ParseStatus.mergeObjectSync(status, pairs);
    }
  }
  get element() {
    return this._def.valueType;
  }
  static create(first, second, third) {
    if (second instanceof ZodType) {
      return new _ZodRecord({
        keyType: first,
        valueType: second,
        typeName: ZodFirstPartyTypeKind.ZodRecord,
        ...processCreateParams(third)
      });
    }
    return new _ZodRecord({
      keyType: ZodString.create(),
      valueType: first,
      typeName: ZodFirstPartyTypeKind.ZodRecord,
      ...processCreateParams(second)
    });
  }
};
var ZodMap = class extends ZodType {
  static {
    __name(this, "ZodMap");
  }
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.map) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.map,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const keyType = this._def.keyType;
    const valueType = this._def.valueType;
    const pairs = [...ctx.data.entries()].map(([key, value], index) => {
      return {
        key: keyType._parse(new ParseInputLazyPath(ctx, key, ctx.path, [index, "key"])),
        value: valueType._parse(new ParseInputLazyPath(ctx, value, ctx.path, [index, "value"]))
      };
    });
    if (ctx.common.async) {
      const finalMap = /* @__PURE__ */ new Map();
      return Promise.resolve().then(async () => {
        for (const pair of pairs) {
          const key = await pair.key;
          const value = await pair.value;
          if (key.status === "aborted" || value.status === "aborted") {
            return INVALID;
          }
          if (key.status === "dirty" || value.status === "dirty") {
            status.dirty();
          }
          finalMap.set(key.value, value.value);
        }
        return { status: status.value, value: finalMap };
      });
    } else {
      const finalMap = /* @__PURE__ */ new Map();
      for (const pair of pairs) {
        const key = pair.key;
        const value = pair.value;
        if (key.status === "aborted" || value.status === "aborted") {
          return INVALID;
        }
        if (key.status === "dirty" || value.status === "dirty") {
          status.dirty();
        }
        finalMap.set(key.value, value.value);
      }
      return { status: status.value, value: finalMap };
    }
  }
};
ZodMap.create = (keyType, valueType, params) => {
  return new ZodMap({
    valueType,
    keyType,
    typeName: ZodFirstPartyTypeKind.ZodMap,
    ...processCreateParams(params)
  });
};
var ZodSet = class _ZodSet extends ZodType {
  static {
    __name(this, "ZodSet");
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.set) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.set,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const def = this._def;
    if (def.minSize !== null) {
      if (ctx.data.size < def.minSize.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_small,
          minimum: def.minSize.value,
          type: "set",
          inclusive: true,
          exact: false,
          message: def.minSize.message
        });
        status.dirty();
      }
    }
    if (def.maxSize !== null) {
      if (ctx.data.size > def.maxSize.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_big,
          maximum: def.maxSize.value,
          type: "set",
          inclusive: true,
          exact: false,
          message: def.maxSize.message
        });
        status.dirty();
      }
    }
    const valueType = this._def.valueType;
    function finalizeSet(elements2) {
      const parsedSet = /* @__PURE__ */ new Set();
      for (const element of elements2) {
        if (element.status === "aborted")
          return INVALID;
        if (element.status === "dirty")
          status.dirty();
        parsedSet.add(element.value);
      }
      return { status: status.value, value: parsedSet };
    }
    __name(finalizeSet, "finalizeSet");
    const elements = [...ctx.data.values()].map((item, i) => valueType._parse(new ParseInputLazyPath(ctx, item, ctx.path, i)));
    if (ctx.common.async) {
      return Promise.all(elements).then((elements2) => finalizeSet(elements2));
    } else {
      return finalizeSet(elements);
    }
  }
  min(minSize, message2) {
    return new _ZodSet({
      ...this._def,
      minSize: { value: minSize, message: errorUtil.toString(message2) }
    });
  }
  max(maxSize, message2) {
    return new _ZodSet({
      ...this._def,
      maxSize: { value: maxSize, message: errorUtil.toString(message2) }
    });
  }
  size(size2, message2) {
    return this.min(size2, message2).max(size2, message2);
  }
  nonempty(message2) {
    return this.min(1, message2);
  }
};
ZodSet.create = (valueType, params) => {
  return new ZodSet({
    valueType,
    minSize: null,
    maxSize: null,
    typeName: ZodFirstPartyTypeKind.ZodSet,
    ...processCreateParams(params)
  });
};
var ZodFunction = class _ZodFunction extends ZodType {
  static {
    __name(this, "ZodFunction");
  }
  constructor() {
    super(...arguments);
    this.validate = this.implement;
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.function) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.function,
        received: ctx.parsedType
      });
      return INVALID;
    }
    function makeArgsIssue(args, error) {
      return makeIssue({
        data: args,
        path: ctx.path,
        errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap(), en_default].filter((x) => !!x),
        issueData: {
          code: ZodIssueCode.invalid_arguments,
          argumentsError: error
        }
      });
    }
    __name(makeArgsIssue, "makeArgsIssue");
    function makeReturnsIssue(returns, error) {
      return makeIssue({
        data: returns,
        path: ctx.path,
        errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap(), en_default].filter((x) => !!x),
        issueData: {
          code: ZodIssueCode.invalid_return_type,
          returnTypeError: error
        }
      });
    }
    __name(makeReturnsIssue, "makeReturnsIssue");
    const params = { errorMap: ctx.common.contextualErrorMap };
    const fn = ctx.data;
    if (this._def.returns instanceof ZodPromise) {
      const me = this;
      return OK(async function(...args) {
        const error = new ZodError([]);
        const parsedArgs = await me._def.args.parseAsync(args, params).catch((e) => {
          error.addIssue(makeArgsIssue(args, e));
          throw error;
        });
        const result = await Reflect.apply(fn, this, parsedArgs);
        const parsedReturns = await me._def.returns._def.type.parseAsync(result, params).catch((e) => {
          error.addIssue(makeReturnsIssue(result, e));
          throw error;
        });
        return parsedReturns;
      });
    } else {
      const me = this;
      return OK(function(...args) {
        const parsedArgs = me._def.args.safeParse(args, params);
        if (!parsedArgs.success) {
          throw new ZodError([makeArgsIssue(args, parsedArgs.error)]);
        }
        const result = Reflect.apply(fn, this, parsedArgs.data);
        const parsedReturns = me._def.returns.safeParse(result, params);
        if (!parsedReturns.success) {
          throw new ZodError([makeReturnsIssue(result, parsedReturns.error)]);
        }
        return parsedReturns.data;
      });
    }
  }
  parameters() {
    return this._def.args;
  }
  returnType() {
    return this._def.returns;
  }
  args(...items) {
    return new _ZodFunction({
      ...this._def,
      args: ZodTuple.create(items).rest(ZodUnknown.create())
    });
  }
  returns(returnType) {
    return new _ZodFunction({
      ...this._def,
      returns: returnType
    });
  }
  implement(func) {
    const validatedFunc = this.parse(func);
    return validatedFunc;
  }
  strictImplement(func) {
    const validatedFunc = this.parse(func);
    return validatedFunc;
  }
  static create(args, returns, params) {
    return new _ZodFunction({
      args: args ? args : ZodTuple.create([]).rest(ZodUnknown.create()),
      returns: returns || ZodUnknown.create(),
      typeName: ZodFirstPartyTypeKind.ZodFunction,
      ...processCreateParams(params)
    });
  }
};
var ZodLazy = class extends ZodType {
  static {
    __name(this, "ZodLazy");
  }
  get schema() {
    return this._def.getter();
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const lazySchema = this._def.getter();
    return lazySchema._parse({ data: ctx.data, path: ctx.path, parent: ctx });
  }
};
ZodLazy.create = (getter, params) => {
  return new ZodLazy({
    getter,
    typeName: ZodFirstPartyTypeKind.ZodLazy,
    ...processCreateParams(params)
  });
};
var ZodLiteral = class extends ZodType {
  static {
    __name(this, "ZodLiteral");
  }
  _parse(input) {
    if (input.data !== this._def.value) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_literal,
        expected: this._def.value
      });
      return INVALID;
    }
    return { status: "valid", value: input.data };
  }
  get value() {
    return this._def.value;
  }
};
ZodLiteral.create = (value, params) => {
  return new ZodLiteral({
    value,
    typeName: ZodFirstPartyTypeKind.ZodLiteral,
    ...processCreateParams(params)
  });
};
function createZodEnum(values2, params) {
  return new ZodEnum({
    values: values2,
    typeName: ZodFirstPartyTypeKind.ZodEnum,
    ...processCreateParams(params)
  });
}
__name(createZodEnum, "createZodEnum");
var ZodEnum = class _ZodEnum extends ZodType {
  static {
    __name(this, "ZodEnum");
  }
  _parse(input) {
    if (typeof input.data !== "string") {
      const ctx = this._getOrReturnCtx(input);
      const expectedValues = this._def.values;
      addIssueToContext(ctx, {
        expected: util.joinValues(expectedValues),
        received: ctx.parsedType,
        code: ZodIssueCode.invalid_type
      });
      return INVALID;
    }
    if (!this._cache) {
      this._cache = new Set(this._def.values);
    }
    if (!this._cache.has(input.data)) {
      const ctx = this._getOrReturnCtx(input);
      const expectedValues = this._def.values;
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_enum_value,
        options: expectedValues
      });
      return INVALID;
    }
    return OK(input.data);
  }
  get options() {
    return this._def.values;
  }
  get enum() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  get Values() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  get Enum() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  extract(values2, newDef = this._def) {
    return _ZodEnum.create(values2, {
      ...this._def,
      ...newDef
    });
  }
  exclude(values2, newDef = this._def) {
    return _ZodEnum.create(this.options.filter((opt) => !values2.includes(opt)), {
      ...this._def,
      ...newDef
    });
  }
};
ZodEnum.create = createZodEnum;
var ZodNativeEnum = class extends ZodType {
  static {
    __name(this, "ZodNativeEnum");
  }
  _parse(input) {
    const nativeEnumValues = util.getValidEnumValues(this._def.values);
    const ctx = this._getOrReturnCtx(input);
    if (ctx.parsedType !== ZodParsedType.string && ctx.parsedType !== ZodParsedType.number) {
      const expectedValues = util.objectValues(nativeEnumValues);
      addIssueToContext(ctx, {
        expected: util.joinValues(expectedValues),
        received: ctx.parsedType,
        code: ZodIssueCode.invalid_type
      });
      return INVALID;
    }
    if (!this._cache) {
      this._cache = new Set(util.getValidEnumValues(this._def.values));
    }
    if (!this._cache.has(input.data)) {
      const expectedValues = util.objectValues(nativeEnumValues);
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_enum_value,
        options: expectedValues
      });
      return INVALID;
    }
    return OK(input.data);
  }
  get enum() {
    return this._def.values;
  }
};
ZodNativeEnum.create = (values2, params) => {
  return new ZodNativeEnum({
    values: values2,
    typeName: ZodFirstPartyTypeKind.ZodNativeEnum,
    ...processCreateParams(params)
  });
};
var ZodPromise = class extends ZodType {
  static {
    __name(this, "ZodPromise");
  }
  unwrap() {
    return this._def.type;
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.promise && ctx.common.async === false) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.promise,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const promisified = ctx.parsedType === ZodParsedType.promise ? ctx.data : Promise.resolve(ctx.data);
    return OK(promisified.then((data) => {
      return this._def.type.parseAsync(data, {
        path: ctx.path,
        errorMap: ctx.common.contextualErrorMap
      });
    }));
  }
};
ZodPromise.create = (schema, params) => {
  return new ZodPromise({
    type: schema,
    typeName: ZodFirstPartyTypeKind.ZodPromise,
    ...processCreateParams(params)
  });
};
var ZodEffects = class extends ZodType {
  static {
    __name(this, "ZodEffects");
  }
  innerType() {
    return this._def.schema;
  }
  sourceType() {
    return this._def.schema._def.typeName === ZodFirstPartyTypeKind.ZodEffects ? this._def.schema.sourceType() : this._def.schema;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    const effect = this._def.effect || null;
    const checkCtx = {
      addIssue: /* @__PURE__ */ __name((arg) => {
        addIssueToContext(ctx, arg);
        if (arg.fatal) {
          status.abort();
        } else {
          status.dirty();
        }
      }, "addIssue"),
      get path() {
        return ctx.path;
      }
    };
    checkCtx.addIssue = checkCtx.addIssue.bind(checkCtx);
    if (effect.type === "preprocess") {
      const processed = effect.transform(ctx.data, checkCtx);
      if (ctx.common.async) {
        return Promise.resolve(processed).then(async (processed2) => {
          if (status.value === "aborted")
            return INVALID;
          const result = await this._def.schema._parseAsync({
            data: processed2,
            path: ctx.path,
            parent: ctx
          });
          if (result.status === "aborted")
            return INVALID;
          if (result.status === "dirty")
            return DIRTY(result.value);
          if (status.value === "dirty")
            return DIRTY(result.value);
          return result;
        });
      } else {
        if (status.value === "aborted")
          return INVALID;
        const result = this._def.schema._parseSync({
          data: processed,
          path: ctx.path,
          parent: ctx
        });
        if (result.status === "aborted")
          return INVALID;
        if (result.status === "dirty")
          return DIRTY(result.value);
        if (status.value === "dirty")
          return DIRTY(result.value);
        return result;
      }
    }
    if (effect.type === "refinement") {
      const executeRefinement = /* @__PURE__ */ __name((acc) => {
        const result = effect.refinement(acc, checkCtx);
        if (ctx.common.async) {
          return Promise.resolve(result);
        }
        if (result instanceof Promise) {
          throw new Error("Async refinement encountered during synchronous parse operation. Use .parseAsync instead.");
        }
        return acc;
      }, "executeRefinement");
      if (ctx.common.async === false) {
        const inner = this._def.schema._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (inner.status === "aborted")
          return INVALID;
        if (inner.status === "dirty")
          status.dirty();
        executeRefinement(inner.value);
        return { status: status.value, value: inner.value };
      } else {
        return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((inner) => {
          if (inner.status === "aborted")
            return INVALID;
          if (inner.status === "dirty")
            status.dirty();
          return executeRefinement(inner.value).then(() => {
            return { status: status.value, value: inner.value };
          });
        });
      }
    }
    if (effect.type === "transform") {
      if (ctx.common.async === false) {
        const base = this._def.schema._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (!isValid(base))
          return INVALID;
        const result = effect.transform(base.value, checkCtx);
        if (result instanceof Promise) {
          throw new Error(`Asynchronous transform encountered during synchronous parse operation. Use .parseAsync instead.`);
        }
        return { status: status.value, value: result };
      } else {
        return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((base) => {
          if (!isValid(base))
            return INVALID;
          return Promise.resolve(effect.transform(base.value, checkCtx)).then((result) => ({
            status: status.value,
            value: result
          }));
        });
      }
    }
    util.assertNever(effect);
  }
};
ZodEffects.create = (schema, effect, params) => {
  return new ZodEffects({
    schema,
    typeName: ZodFirstPartyTypeKind.ZodEffects,
    effect,
    ...processCreateParams(params)
  });
};
ZodEffects.createWithPreprocess = (preprocess, schema, params) => {
  return new ZodEffects({
    schema,
    effect: { type: "preprocess", transform: preprocess },
    typeName: ZodFirstPartyTypeKind.ZodEffects,
    ...processCreateParams(params)
  });
};
var ZodOptional = class extends ZodType {
  static {
    __name(this, "ZodOptional");
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType === ZodParsedType.undefined) {
      return OK(void 0);
    }
    return this._def.innerType._parse(input);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodOptional.create = (type, params) => {
  return new ZodOptional({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodOptional,
    ...processCreateParams(params)
  });
};
var ZodNullable = class extends ZodType {
  static {
    __name(this, "ZodNullable");
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType === ZodParsedType.null) {
      return OK(null);
    }
    return this._def.innerType._parse(input);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodNullable.create = (type, params) => {
  return new ZodNullable({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodNullable,
    ...processCreateParams(params)
  });
};
var ZodDefault = class extends ZodType {
  static {
    __name(this, "ZodDefault");
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    let data = ctx.data;
    if (ctx.parsedType === ZodParsedType.undefined) {
      data = this._def.defaultValue();
    }
    return this._def.innerType._parse({
      data,
      path: ctx.path,
      parent: ctx
    });
  }
  removeDefault() {
    return this._def.innerType;
  }
};
ZodDefault.create = (type, params) => {
  return new ZodDefault({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodDefault,
    defaultValue: typeof params.default === "function" ? params.default : () => params.default,
    ...processCreateParams(params)
  });
};
var ZodCatch = class extends ZodType {
  static {
    __name(this, "ZodCatch");
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const newCtx = {
      ...ctx,
      common: {
        ...ctx.common,
        issues: []
      }
    };
    const result = this._def.innerType._parse({
      data: newCtx.data,
      path: newCtx.path,
      parent: {
        ...newCtx
      }
    });
    if (isAsync(result)) {
      return result.then((result2) => {
        return {
          status: "valid",
          value: result2.status === "valid" ? result2.value : this._def.catchValue({
            get error() {
              return new ZodError(newCtx.common.issues);
            },
            input: newCtx.data
          })
        };
      });
    } else {
      return {
        status: "valid",
        value: result.status === "valid" ? result.value : this._def.catchValue({
          get error() {
            return new ZodError(newCtx.common.issues);
          },
          input: newCtx.data
        })
      };
    }
  }
  removeCatch() {
    return this._def.innerType;
  }
};
ZodCatch.create = (type, params) => {
  return new ZodCatch({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodCatch,
    catchValue: typeof params.catch === "function" ? params.catch : () => params.catch,
    ...processCreateParams(params)
  });
};
var ZodNaN = class extends ZodType {
  static {
    __name(this, "ZodNaN");
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.nan) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.nan,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return { status: "valid", value: input.data };
  }
};
ZodNaN.create = (params) => {
  return new ZodNaN({
    typeName: ZodFirstPartyTypeKind.ZodNaN,
    ...processCreateParams(params)
  });
};
var BRAND = /* @__PURE__ */ Symbol("zod_brand");
var ZodBranded = class extends ZodType {
  static {
    __name(this, "ZodBranded");
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const data = ctx.data;
    return this._def.type._parse({
      data,
      path: ctx.path,
      parent: ctx
    });
  }
  unwrap() {
    return this._def.type;
  }
};
var ZodPipeline = class _ZodPipeline extends ZodType {
  static {
    __name(this, "ZodPipeline");
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.common.async) {
      const handleAsync = /* @__PURE__ */ __name(async () => {
        const inResult = await this._def.in._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (inResult.status === "aborted")
          return INVALID;
        if (inResult.status === "dirty") {
          status.dirty();
          return DIRTY(inResult.value);
        } else {
          return this._def.out._parseAsync({
            data: inResult.value,
            path: ctx.path,
            parent: ctx
          });
        }
      }, "handleAsync");
      return handleAsync();
    } else {
      const inResult = this._def.in._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
      if (inResult.status === "aborted")
        return INVALID;
      if (inResult.status === "dirty") {
        status.dirty();
        return {
          status: "dirty",
          value: inResult.value
        };
      } else {
        return this._def.out._parseSync({
          data: inResult.value,
          path: ctx.path,
          parent: ctx
        });
      }
    }
  }
  static create(a, b2) {
    return new _ZodPipeline({
      in: a,
      out: b2,
      typeName: ZodFirstPartyTypeKind.ZodPipeline
    });
  }
};
var ZodReadonly = class extends ZodType {
  static {
    __name(this, "ZodReadonly");
  }
  _parse(input) {
    const result = this._def.innerType._parse(input);
    const freeze = /* @__PURE__ */ __name((data) => {
      if (isValid(data)) {
        data.value = Object.freeze(data.value);
      }
      return data;
    }, "freeze");
    return isAsync(result) ? result.then((data) => freeze(data)) : freeze(result);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodReadonly.create = (type, params) => {
  return new ZodReadonly({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodReadonly,
    ...processCreateParams(params)
  });
};
function cleanParams(params, data) {
  const p = typeof params === "function" ? params(data) : typeof params === "string" ? { message: params } : params;
  const p2 = typeof p === "string" ? { message: p } : p;
  return p2;
}
__name(cleanParams, "cleanParams");
function custom(check, _params = {}, fatal) {
  if (check)
    return ZodAny.create().superRefine((data, ctx) => {
      const r = check(data);
      if (r instanceof Promise) {
        return r.then((r2) => {
          if (!r2) {
            const params = cleanParams(_params, data);
            const _fatal = params.fatal ?? fatal ?? true;
            ctx.addIssue({ code: "custom", ...params, fatal: _fatal });
          }
        });
      }
      if (!r) {
        const params = cleanParams(_params, data);
        const _fatal = params.fatal ?? fatal ?? true;
        ctx.addIssue({ code: "custom", ...params, fatal: _fatal });
      }
      return;
    });
  return ZodAny.create();
}
__name(custom, "custom");
var late = {
  object: ZodObject.lazycreate
};
var ZodFirstPartyTypeKind;
(function(ZodFirstPartyTypeKind2) {
  ZodFirstPartyTypeKind2["ZodString"] = "ZodString";
  ZodFirstPartyTypeKind2["ZodNumber"] = "ZodNumber";
  ZodFirstPartyTypeKind2["ZodNaN"] = "ZodNaN";
  ZodFirstPartyTypeKind2["ZodBigInt"] = "ZodBigInt";
  ZodFirstPartyTypeKind2["ZodBoolean"] = "ZodBoolean";
  ZodFirstPartyTypeKind2["ZodDate"] = "ZodDate";
  ZodFirstPartyTypeKind2["ZodSymbol"] = "ZodSymbol";
  ZodFirstPartyTypeKind2["ZodUndefined"] = "ZodUndefined";
  ZodFirstPartyTypeKind2["ZodNull"] = "ZodNull";
  ZodFirstPartyTypeKind2["ZodAny"] = "ZodAny";
  ZodFirstPartyTypeKind2["ZodUnknown"] = "ZodUnknown";
  ZodFirstPartyTypeKind2["ZodNever"] = "ZodNever";
  ZodFirstPartyTypeKind2["ZodVoid"] = "ZodVoid";
  ZodFirstPartyTypeKind2["ZodArray"] = "ZodArray";
  ZodFirstPartyTypeKind2["ZodObject"] = "ZodObject";
  ZodFirstPartyTypeKind2["ZodUnion"] = "ZodUnion";
  ZodFirstPartyTypeKind2["ZodDiscriminatedUnion"] = "ZodDiscriminatedUnion";
  ZodFirstPartyTypeKind2["ZodIntersection"] = "ZodIntersection";
  ZodFirstPartyTypeKind2["ZodTuple"] = "ZodTuple";
  ZodFirstPartyTypeKind2["ZodRecord"] = "ZodRecord";
  ZodFirstPartyTypeKind2["ZodMap"] = "ZodMap";
  ZodFirstPartyTypeKind2["ZodSet"] = "ZodSet";
  ZodFirstPartyTypeKind2["ZodFunction"] = "ZodFunction";
  ZodFirstPartyTypeKind2["ZodLazy"] = "ZodLazy";
  ZodFirstPartyTypeKind2["ZodLiteral"] = "ZodLiteral";
  ZodFirstPartyTypeKind2["ZodEnum"] = "ZodEnum";
  ZodFirstPartyTypeKind2["ZodEffects"] = "ZodEffects";
  ZodFirstPartyTypeKind2["ZodNativeEnum"] = "ZodNativeEnum";
  ZodFirstPartyTypeKind2["ZodOptional"] = "ZodOptional";
  ZodFirstPartyTypeKind2["ZodNullable"] = "ZodNullable";
  ZodFirstPartyTypeKind2["ZodDefault"] = "ZodDefault";
  ZodFirstPartyTypeKind2["ZodCatch"] = "ZodCatch";
  ZodFirstPartyTypeKind2["ZodPromise"] = "ZodPromise";
  ZodFirstPartyTypeKind2["ZodBranded"] = "ZodBranded";
  ZodFirstPartyTypeKind2["ZodPipeline"] = "ZodPipeline";
  ZodFirstPartyTypeKind2["ZodReadonly"] = "ZodReadonly";
})(ZodFirstPartyTypeKind || (ZodFirstPartyTypeKind = {}));
var instanceOfType = /* @__PURE__ */ __name((cls, params = {
  message: `Input not instance of ${cls.name}`
}) => custom((data) => data instanceof cls, params), "instanceOfType");
var stringType = ZodString.create;
var numberType = ZodNumber.create;
var nanType = ZodNaN.create;
var bigIntType = ZodBigInt.create;
var booleanType = ZodBoolean.create;
var dateType = ZodDate.create;
var symbolType = ZodSymbol.create;
var undefinedType = ZodUndefined.create;
var nullType = ZodNull.create;
var anyType = ZodAny.create;
var unknownType = ZodUnknown.create;
var neverType = ZodNever.create;
var voidType = ZodVoid.create;
var arrayType = ZodArray.create;
var objectType = ZodObject.create;
var strictObjectType = ZodObject.strictCreate;
var unionType = ZodUnion.create;
var discriminatedUnionType = ZodDiscriminatedUnion.create;
var intersectionType = ZodIntersection.create;
var tupleType = ZodTuple.create;
var recordType = ZodRecord.create;
var mapType = ZodMap.create;
var setType = ZodSet.create;
var functionType = ZodFunction.create;
var lazyType = ZodLazy.create;
var literalType = ZodLiteral.create;
var enumType = ZodEnum.create;
var nativeEnumType = ZodNativeEnum.create;
var promiseType = ZodPromise.create;
var effectsType = ZodEffects.create;
var optionalType = ZodOptional.create;
var nullableType = ZodNullable.create;
var preprocessType = ZodEffects.createWithPreprocess;
var pipelineType = ZodPipeline.create;
var ostring = /* @__PURE__ */ __name(() => stringType().optional(), "ostring");
var onumber = /* @__PURE__ */ __name(() => numberType().optional(), "onumber");
var oboolean = /* @__PURE__ */ __name(() => booleanType().optional(), "oboolean");
var coerce = {
  string: /* @__PURE__ */ __name(((arg) => ZodString.create({ ...arg, coerce: true })), "string"),
  number: /* @__PURE__ */ __name(((arg) => ZodNumber.create({ ...arg, coerce: true })), "number"),
  boolean: /* @__PURE__ */ __name(((arg) => ZodBoolean.create({
    ...arg,
    coerce: true
  })), "boolean"),
  bigint: /* @__PURE__ */ __name(((arg) => ZodBigInt.create({ ...arg, coerce: true })), "bigint"),
  date: /* @__PURE__ */ __name(((arg) => ZodDate.create({ ...arg, coerce: true })), "date")
};
var NEVER = INVALID;

// src/repository/categoryRepo.ts
var VALID_COLLECTION_COLORS = /* @__PURE__ */ new Set([
  "blue",
  "coral",
  "tangerine",
  "rose",
  "amber",
  "blush",
  "sand",
  "emerald",
  "teal",
  "slate"
]);
function slugifyCategory(name) {
  const s = name.trim().toLowerCase();
  let out = "";
  let prevDash = false;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 97 && code <= 122 || code >= 48 && code <= 57) {
      out += s[i];
      prevDash = false;
    } else if (!prevDash && out.length > 0) {
      out += "-";
      prevDash = true;
    }
  }
  const trimmed = out.replace(/^-+|-+$/g, "");
  if (!trimmed) return "category";
  return trimmed.length > 64 ? trimmed.slice(0, 64) : trimmed;
}
__name(slugifyCategory, "slugifyCategory");
function mapCategoryRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    organizationId: row.organization_id,
    name: row.name,
    slug: row.slug,
    color: row.color,
    ...row.ebook_count !== void 0 ? { ebookCount: Number(row.ebook_count) } : {},
    ...row.created_at ? { createdAt: row.created_at } : {}
  };
}
__name(mapCategoryRow, "mapCategoryRow");
var CategoryRepo = class {
  static {
    __name(this, "CategoryRepo");
  }
  async list(db, userId, orgId) {
    try {
      const rows = await db`
        SELECT
          c.id::text AS id,
          c.user_id,
          c.organization_id::text AS organization_id,
          c.name,
          c.slug,
          c.color,
          COUNT(f.id)::int AS ebook_count,
          c.created_at::text AS created_at
        FROM public.categories c
        LEFT JOIN public.ebook_categories ec ON ec.category_id = c.id
        LEFT JOIN public.flipbooks f ON f.id = ec.ebook_id AND f.deleted_at IS NULL
        WHERE (
          (${orgId} <> '' AND c.organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND c.user_id = ${userId} AND c.organization_id IS NULL)
        )
        GROUP BY c.id
        ORDER BY lower(c.name) ASC
      `;
      return rows.map(mapCategoryRow);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async create(db, userId, orgId, name, color = "blue") {
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > 48) {
      throw validationError("Category name must be 1 to 48 characters.", [
        { field: "name", code: "INVALID_LENGTH", message: "1 to 48 characters required" }
      ]);
    }
    const resolvedColor = color || "blue";
    if (!VALID_COLLECTION_COLORS.has(resolvedColor)) {
      throw validationError("Invalid category color.", [
        { field: "color", code: "INVALID_COLOR", message: "invalid color" }
      ]);
    }
    const slug = slugifyCategory(trimmed);
    try {
      const rows = await db`
        INSERT INTO public.categories (user_id, organization_id, workspace_id, name, slug, color)
        VALUES (
          ${userId},
          NULLIF(${orgId}, '')::uuid,
          COALESCE(
            NULLIF(${orgId}, '')::uuid,
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${userId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${trimmed}, ${slug}, ${resolvedColor}
        )
        RETURNING id::text AS id, user_id, organization_id::text AS organization_id,
                  name, slug, color, created_at::text AS created_at
      `;
      const row = rows[0];
      if (!row) throw notFound("Category could not be created.");
      return mapCategoryRow(row);
    } catch (err) {
      throw mapPostgresError(err, "A category with this name already exists.");
    }
  }
  async update(db, userId, orgId, id, patch) {
    if (!isUUID(id)) {
      throw badRequest("Invalid category ID.");
    }
    let nextName = null;
    let nextSlug = null;
    if (patch.name !== void 0) {
      const trimmed = patch.name.trim();
      if (trimmed.length === 0 || trimmed.length > 48) {
        throw validationError("Category name must be 1 to 48 characters.", [
          { field: "name", code: "INVALID_LENGTH", message: "1 to 48 characters required" }
        ]);
      }
      nextName = trimmed;
      nextSlug = slugifyCategory(trimmed);
    }
    let nextColor = null;
    if (patch.color !== void 0) {
      if (!VALID_COLLECTION_COLORS.has(patch.color)) {
        throw validationError("Invalid category color.", [
          { field: "color", code: "INVALID_COLOR", message: "invalid color" }
        ]);
      }
      nextColor = patch.color;
    }
    try {
      const rows = await db`
        UPDATE public.categories
        SET
          name = COALESCE(NULLIF(btrim(${nextName}), ''), name),
          slug = COALESCE(NULLIF(${nextSlug}, ''), slug),
          color = COALESCE(NULLIF(${nextColor}, ''), color)
        WHERE id = ${id}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
        RETURNING id::text AS id, user_id, organization_id::text AS organization_id,
                  name, slug, color, created_at::text AS created_at
      `;
      const row = rows[0];
      if (!row) throw notFound("Category not found.");
      return mapCategoryRow(row);
    } catch (err) {
      throw mapPostgresError(err, "Category not found.");
    }
  }
  async delete(db, userId, orgId, id) {
    if (!isUUID(id)) {
      throw badRequest("Invalid category ID.");
    }
    try {
      const res = await db`
        DELETE FROM public.categories
        WHERE id = ${id}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
      `;
      if (res.count === 0) {
        throw notFound("Category not found.");
      }
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async setEbookCategories(tx, userId, orgId, ebookId, categoryIds) {
    const seen = /* @__PURE__ */ new Set();
    const dedup = [];
    for (const rawId of categoryIds) {
      const cid = rawId.trim();
      if (!cid) continue;
      if (!isUUID(cid)) throw badRequest("Invalid category ID.");
      if (!seen.has(cid)) {
        seen.add(cid);
        dedup.push(cid);
      }
    }
    if (dedup.length > 10) {
      throw validationError("An ebook can have at most 10 categories.", [
        { field: "categoryIds", code: "TOO_MANY_CATEGORIES", message: "maximum 10 categories" }
      ]);
    }
    try {
      await tx`DELETE FROM public.ebook_categories WHERE ebook_id = ${ebookId}::uuid`;
      if (dedup.length === 0) return [];
      const rows = await tx`
        SELECT id::text AS id, user_id, organization_id::text AS organization_id,
               name, slug, color, created_at::text AS created_at
        FROM public.categories
        WHERE id = ANY(${toPgUuidArray(dedup)}::uuid[]) AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
      `;
      if (rows.length !== dedup.length) {
        throw forbidden(
          ErrorCodes.Forbidden,
          "One or more categories do not belong to this workspace."
        );
      }
      await tx`
        INSERT INTO public.ebook_categories (ebook_id, category_id, workspace_id)
        SELECT f.id, unnest(${toPgUuidArray(dedup)}::uuid[]), f.workspace_id
        FROM public.flipbooks f
        WHERE f.id = ${ebookId}::uuid
        ON CONFLICT (ebook_id, category_id) DO NOTHING
      `;
      return rows.map(mapCategoryRow);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async attachCategoriesToFlipbooks(db, books) {
    if (books.length === 0) return;
    const ids2 = books.map((b2) => b2.id).filter((id) => isUUID(id));
    if (ids2.length === 0) return;
    try {
      const rows = await db`
        SELECT ec.ebook_id::text AS ebook_id, c.id::text AS id, c.name, c.slug, c.color
        FROM public.ebook_categories ec
        JOIN public.categories c ON c.id = ec.category_id
        WHERE ec.ebook_id = ANY(${toPgUuidArray(ids2)}::uuid[])
        ORDER BY lower(c.name) ASC
      `;
      const byBook = /* @__PURE__ */ new Map();
      for (const row of rows) {
        const list = byBook.get(row.ebook_id) ?? [];
        list.push({ id: row.id, name: row.name, slug: row.slug, color: row.color });
        byBook.set(row.ebook_id, list);
      }
      for (const book of books) {
        const cats = byBook.get(book.id);
        if (cats) book.categories = cats;
      }
    } catch {
      return;
    }
  }
};

// src/domain/membership.ts
var MemberStatuses = {
  Active: "active",
  Suspended: "suspended"
};
var InviteStatuses = {
  Pending: "pending",
  Accepted: "accepted",
  Revoked: "revoked",
  Expired: "expired"
};
function authorizeWorkspacePermission(ws, member, perm) {
  if (member.status !== MemberStatuses.Active) {
    throw forbidden(ErrorCodes.MemberSuspended, "Your workspace membership is suspended.");
  }
  if (perm === Permissions.MembersInvite || perm === Permissions.MembersManage || perm === Permissions.AdminTransfer || perm === Permissions.AuditRead) {
    if (ws.type !== WorkspaceTypes.Enterprise || ws.plan !== Plans.Enterprise) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        "Team invitations and organization governance require an Enterprise plan."
      );
    }
  }
  if (isWorkspaceFrozen(ws)) {
    if (perm === Permissions.ResourceWrite || perm === Permissions.ResourceShare || perm === Permissions.MembersInvite || perm === Permissions.MembersManage) {
      throw forbidden(
        ErrorCodes.OrgBillingFrozen,
        "Organization subscription is canceled or unpaid. Renew to restore edits and invitations."
      );
    }
  }
  if (perm === Permissions.ResourceShare && ws.plan === Plans.Free) {
    throw forbidden(ErrorCodes.PlanUpgrade, "External sharing requires Standard or Enterprise plan.");
  }
  if (member.role === Roles.Admin) {
    return;
  }
  if (member.role === Roles.Editor) {
    if (perm === Permissions.ResourceRead || perm === Permissions.ResourceWrite || perm === Permissions.ResourceShare) {
      return;
    }
    throw forbidden(ErrorCodes.Forbidden, "Only the organization admin can perform this action.");
  }
  if (member.role === Roles.Viewer) {
    if (perm === Permissions.ResourceRead) {
      return;
    }
    throw forbidden(ErrorCodes.Forbidden, "Viewers have read-only access in this organization.");
  }
  throw forbidden(ErrorCodes.Forbidden, "Invalid workspace role.");
}
__name(authorizeWorkspacePermission, "authorizeWorkspacePermission");

// src/service/scopeAuth.ts
async function authorizeScope(db, userId, orgId, requireEdit) {
  try {
    const profileRows = await db`
      SELECT COALESCE(role, 'viewer') AS role, COALESCE(is_suspended, false) AS is_suspended
      FROM public.profiles
      WHERE id = ${userId}
      LIMIT 1
    `;
    const profile = profileRows[0];
    if (profile) {
      if (profile.is_suspended) {
        throw forbidden(ErrorCodes.AccountSuspended, "Account is suspended.");
      }
      if (!orgId && requireEdit && profile.role === Roles.Viewer) {
        throw forbidden(ErrorCodes.Forbidden, "Viewers have read-only access.");
      }
    }
    if (orgId) {
      if (!isUUID(orgId)) {
        throw badRequest("Invalid organization ID.");
      }
      const memberRows = await db`
        SELECT role, status
        FROM public.workspace_members
        WHERE workspace_id = ${orgId}::uuid AND user_id = ${userId}
        LIMIT 1
      `;
      const member = memberRows[0];
      if (!member) {
        throw forbidden(ErrorCodes.ForbiddenWorkspace, "You are not a member of this organization.");
      }
      if (member.status !== "active") {
        throw forbidden(ErrorCodes.MemberSuspended, "Your organization membership is suspended.");
      }
      if (requireEdit && member.role === Roles.Viewer) {
        throw forbidden(ErrorCodes.Forbidden, "Viewers have read-only access in this organization.");
      }
    }
  } catch (err) {
    throw mapPostgresError(err);
  }
}
__name(authorizeScope, "authorizeScope");
function toIso4(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso4, "toIso");
async function authorizeWorkspacePermissionDb(db, workspaceId, userId, perm) {
  if (!isUUID(workspaceId)) {
    throw badRequest("Invalid workspace ID.");
  }
  try {
    const rows = await db`
      SELECT
        w.id::text AS ws_id,
        w.name AS ws_name,
        w.slug AS ws_slug,
        w.type AS ws_type,
        w.plan_tier AS ws_plan,
        w.owner_user_id AS ws_owner_user_id,
        w.seat_limit AS ws_seat_limit,
        w.subscription_status AS ws_sub_status,
        w.created_at AS ws_created_at,
        w.updated_at AS ws_updated_at,
        m.id::text AS m_id,
        m.user_id AS m_user_id,
        COALESCE(m.email, '') AS m_email,
        m.role AS m_role,
        m.status AS m_status,
        m.joined_at AS m_joined_at
      FROM public.workspaces w
      LEFT JOIN public.workspace_members m
        ON m.workspace_id = w.id AND m.user_id = ${userId}
      WHERE w.id = ${workspaceId}::uuid AND w.deleted_at IS NULL
      LIMIT 1
    `;
    const row = rows[0];
    if (!row) {
      throw notFound("Workspace not found.");
    }
    if (!row.m_id) {
      throw forbidden(ErrorCodes.ForbiddenWorkspace, "You are not a member of this workspace.");
    }
    const workspace = {
      id: row.ws_id,
      name: row.ws_name,
      slug: row.ws_slug,
      type: row.ws_type,
      plan: row.ws_plan,
      ownerUserId: row.ws_owner_user_id,
      seatLimit: Number(row.ws_seat_limit ?? 1),
      subscriptionStatus: row.ws_sub_status,
      createdAt: toIso4(row.ws_created_at),
      updatedAt: toIso4(row.ws_updated_at)
    };
    const member = {
      id: row.m_id,
      workspaceId: row.ws_id,
      userId: row.m_user_id,
      email: row.m_email,
      role: row.m_role,
      status: row.m_status,
      joinedAt: toIso4(row.m_joined_at)
    };
    authorizeWorkspacePermission(workspace, member, perm);
    return { workspace, member };
  } catch (err) {
    throw mapPostgresError(err);
  }
}
__name(authorizeWorkspacePermissionDb, "authorizeWorkspacePermissionDb");
async function readKvJson(kv, key) {
  if (!kv) return null;
  try {
    const raw2 = await kv.get(key);
    if (!raw2) return null;
    return JSON.parse(raw2);
  } catch {
    return null;
  }
}
__name(readKvJson, "readKvJson");
async function writeKvJson(kv, key, value, ttlSeconds = 30) {
  if (!kv) return;
  try {
    await kv.put(key, JSON.stringify(value), { expirationTtl: ttlSeconds });
  } catch {
    return;
  }
}
__name(writeKvJson, "writeKvJson");
async function deleteKvKey(kv, key) {
  if (!kv) return;
  try {
    await kv.delete(key);
  } catch {
    return;
  }
}
__name(deleteKvKey, "deleteKvKey");

// src/http/httpx/decode.ts
var FORBIDDEN_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function sanitizeJsonValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      out[k] = sanitizeJsonValue(v);
    }
    return out;
  }
  return value;
}
__name(sanitizeJsonValue, "sanitizeJsonValue");
function mapZodIssueCode(code) {
  switch (code) {
    case "invalid_type":
      return "REQUIRED";
    case "invalid_string":
      return "INVALID_FORMAT";
    case "too_small":
    case "too_big":
      return "OUT_OF_RANGE";
    case "invalid_enum_value":
    case "invalid_literal":
      return "INVALID_OPTION";
    default:
      return "INVALID_VALUE";
  }
}
__name(mapZodIssueCode, "mapZodIssueCode");
function zodErrorToFields(err) {
  return err.issues.map((issue) => ({
    field: issue.path.join(".") || "body",
    code: mapZodIssueCode(issue.code),
    message: issue.message
  }));
}
__name(zodErrorToFields, "zodErrorToFields");
async function readBoundedText(request, maxBytes) {
  const limit = maxBytes > 0 ? maxBytes : 2 * 1024 * 1024;
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const declared = Number.parseInt(contentLength, 10);
    if (Number.isFinite(declared) && declared > limit) {
      throw payloadTooLarge();
    }
  }
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => void 0);
      throw payloadTooLarge();
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}
__name(readBoundedText, "readBoundedText");
async function decodeJson(request, maxBytes, allowEmpty = false) {
  const raw2 = await readBoundedText(request, maxBytes);
  if (!raw2.trim()) {
    if (allowEmpty) return {};
    throw invalidJson("Request body must not be empty.");
  }
  let parsed;
  try {
    parsed = JSON.parse(raw2);
  } catch {
    throw invalidJson("Invalid JSON request body.");
  }
  return sanitizeJsonValue(parsed);
}
__name(decodeJson, "decodeJson");
async function decodeAndValidate(request, schema, maxBytes) {
  const raw2 = await decodeJson(request, maxBytes, false);
  const result = schema.safeParse(raw2);
  if (!result.success) {
    throw validationError(
      "Please correct the highlighted fields and try again.",
      zodErrorToFields(result.error)
    );
  }
  return result.data;
}
__name(decodeAndValidate, "decodeAndValidate");

// src/http/handlers/categoryHandler.ts
var categoryRepo = new CategoryRepo();
var createCategorySchema = external_exports.object({
  name: external_exports.string().optional().default(""),
  color: external_exports.string().optional().default("blue")
});
var updateCategorySchema = external_exports.object({
  name: external_exports.string().optional(),
  color: external_exports.string().optional()
});
async function handleListCategories(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const sql = c.get("getSql")();
  const t0 = performance.now();
  const categories = await withWorkspaceTx(
    sql,
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, false);
      return categoryRepo.list(tx, identity.clerkUserId, orgId);
    }
  );
  c.get("stages").record("categories_db", performance.now() - t0);
  return writeJson(c, 200, { categories });
}
__name(handleListCategories, "handleListCategories");
async function handleCreateCategory(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const raw2 = await decodeJson(c.req.raw, 32 * 1024, true);
  const parsed = createCategorySchema.safeParse(raw2);
  const name = parsed.success ? parsed.data.name : "";
  const color = parsed.success ? parsed.data.color : "blue";
  const created = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return categoryRepo.create(tx, identity.clerkUserId, orgId, name, color);
    }
  );
  return writeJson(c, 201, created);
}
__name(handleCreateCategory, "handleCreateCategory");
async function handleUpdateCategory(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const catId = c.req.param("id") ?? "";
  const raw2 = await decodeJson(c.req.raw, 32 * 1024, true);
  const parsed = updateCategorySchema.safeParse(raw2);
  const patch = parsed.success ? parsed.data : {};
  const updated = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return categoryRepo.update(tx, identity.clerkUserId, orgId, catId, patch);
    }
  );
  return writeJson(c, 200, updated);
}
__name(handleUpdateCategory, "handleUpdateCategory");
async function handleDeleteCategory(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const catId = c.req.param("id") ?? "";
  await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      await categoryRepo.delete(tx, identity.clerkUserId, orgId, catId);
    }
  );
  return writeJson(c, 200, { deleted: true });
}
__name(handleDeleteCategory, "handleDeleteCategory");

// src/repository/collectionRepo.ts
var MAX_COLLECTION_DEPTH = 3;
function toIso5(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso5, "toIso");
function mapCollectionRow(row, fallbackDepth = 1) {
  return {
    id: row.id,
    userId: row.user_id,
    organizationId: row.organization_id,
    parentId: row.parent_id,
    name: row.name,
    color: row.color,
    depth: Number(row.depth ?? fallbackDepth),
    bookCount: Number(row.book_count ?? 0),
    createdAt: toIso5(row.created_at),
    updatedAt: toIso5(row.updated_at)
  };
}
__name(mapCollectionRow, "mapCollectionRow");
var CollectionRepo = class {
  static {
    __name(this, "CollectionRepo");
  }
  async list(db, userId, orgId) {
    try {
      const [countsRows, treeRows] = await Promise.all([
        db`
          SELECT
            COUNT(*)::int AS total_count,
            COUNT(*) FILTER (WHERE collection_id IS NULL)::int AS unfiled_count
          FROM public.flipbooks
          WHERE deleted_at IS NULL AND (
            (${orgId} <> '' AND (workspace_id = NULLIF(${orgId}, '')::uuid OR org_id = NULLIF(${orgId}, '')::uuid))
            OR (${orgId} = '' AND user_id = ${userId} AND org_id IS NULL)
          )
        `,
        db`
          WITH RECURSIVE tree AS (
            SELECT id, user_id, organization_id, parent_id, name, color, created_at, updated_at, 1 AS depth
            FROM public.collections
            WHERE parent_id IS NULL AND (
              (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
              OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
            )
            UNION ALL
            SELECT c.id, c.user_id, c.organization_id, c.parent_id, c.name, c.color, c.created_at, c.updated_at, t.depth + 1
            FROM public.collections c
            JOIN tree t ON c.parent_id = t.id
            WHERE t.depth < 3
          )
          SELECT t.id::text AS id, t.user_id, t.organization_id::text AS organization_id,
                 t.parent_id::text AS parent_id, t.name, t.color, t.depth,
                 COUNT(f.id)::int AS book_count, t.created_at, t.updated_at
          FROM tree t
          LEFT JOIN public.flipbooks f ON f.collection_id = t.id AND f.deleted_at IS NULL
          GROUP BY t.id, t.user_id, t.organization_id, t.parent_id, t.name, t.color, t.depth, t.created_at, t.updated_at
          ORDER BY t.depth ASC, lower(t.name) ASC
        `
      ]);
      return {
        collections: treeRows.map((row) => mapCollectionRow(row)),
        totalCount: Number(countsRows[0]?.total_count ?? 0),
        unfiledCount: Number(countsRows[0]?.unfiled_count ?? 0)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async create(db, userId, orgId, parentId, name, color = "blue") {
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 80) {
      throw validationError("Folder name must be 1 to 80 characters.", [
        { field: "name", code: "OUT_OF_RANGE", message: "must be 1..80 characters" }
      ]);
    }
    const resolvedColor = color || "blue";
    if (!VALID_COLLECTION_COLORS.has(resolvedColor)) {
      throw validationError("Invalid folder color.", [
        { field: "color", code: "INVALID_ENUM", message: "invalid folder color" }
      ]);
    }
    const cleanParent = parentId && parentId.trim() ? parentId.trim() : null;
    if (cleanParent && !isUUID(cleanParent)) {
      throw badRequest("Invalid parent folder ID.");
    }
    let depth = 1;
    try {
      if (cleanParent) {
        const ancRows = await db`
          WITH RECURSIVE anc AS (
            SELECT id, parent_id, 1 AS d
            FROM public.collections
            WHERE id = ${cleanParent}::uuid AND (
              (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
              OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
            )
            UNION ALL
            SELECT c.id, c.parent_id, a.d + 1
            FROM public.collections c
            JOIN anc a ON c.id = a.parent_id
            WHERE a.d < 10
          )
          SELECT COALESCE(MAX(d), 0)::int AS max_depth FROM anc
        `;
        const parentDepth = Number(ancRows[0]?.max_depth ?? 0);
        if (parentDepth === 0) {
          throw notFound("Parent folder not found.");
        }
        depth = parentDepth + 1;
        if (depth > MAX_COLLECTION_DEPTH) {
          throw validationError("Folders can only be nested up to 3 levels deep.", [
            { field: "parentId", code: "MAX_DEPTH", message: "max nesting depth is 3" }
          ]);
        }
      }
      const rows = await db`
        INSERT INTO public.collections (user_id, organization_id, workspace_id, parent_id, name, color)
        VALUES (
          ${userId},
          NULLIF(${orgId}, '')::uuid,
          COALESCE(
            NULLIF(${orgId}, '')::uuid,
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${userId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${cleanParent}::uuid, ${trimmed}, ${resolvedColor}
        )
        RETURNING id::text AS id, user_id, organization_id::text AS organization_id,
                  parent_id::text AS parent_id, name, color, created_at, updated_at
      `;
      const row = rows[0];
      if (!row) throw notFound("Folder could not be created.");
      return mapCollectionRow(row, depth);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async update(db, userId, orgId, id, patch) {
    if (!isUUID(id)) {
      throw badRequest("Invalid folder ID.");
    }
    try {
      const existingRows = await db`
        SELECT name, color, parent_id::text AS parent_id
        FROM public.collections
        WHERE id = ${id}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
        LIMIT 1
      `;
      const current = existingRows[0];
      if (!current) throw notFound("Folder not found.");
      let nextName = current.name;
      if (patch.name !== void 0) {
        const trimmed = patch.name.trim();
        if (trimmed.length < 1 || trimmed.length > 80) {
          throw validationError("Folder name must be 1 to 80 characters.");
        }
        nextName = trimmed;
      }
      let nextColor = current.color;
      if (patch.color !== void 0) {
        if (!VALID_COLLECTION_COLORS.has(patch.color)) {
          throw validationError("Invalid folder color.");
        }
        nextColor = patch.color;
      }
      let nextParent = current.parent_id;
      if (patch.setParent) {
        if (!patch.parentId || !patch.parentId.trim()) {
          nextParent = null;
        } else {
          const p = patch.parentId.trim();
          if (!isUUID(p)) throw badRequest("Invalid parent folder ID.");
          if (p === id) {
            throw validationError("A folder cannot be moved into itself.");
          }
          const ancRows = await db`
            WITH RECURSIVE anc AS (
              SELECT id, parent_id, 1 AS d
              FROM public.collections
              WHERE id = ${p}::uuid AND (
                (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
                OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
              )
              UNION ALL
              SELECT c.id, c.parent_id, a.d + 1
              FROM public.collections c
              JOIN anc a ON c.id = a.parent_id
              WHERE a.d < 10
            )
            SELECT COALESCE(BOOL_OR(id = ${id}::uuid), false) AS is_cycle,
                   COALESCE(MAX(d), 0)::int AS max_depth
            FROM anc
          `;
          const parentDepth = Number(ancRows[0]?.max_depth ?? 0);
          if (parentDepth === 0) {
            throw notFound("Target parent folder not found.");
          }
          if (ancRows[0]?.is_cycle) {
            throw validationError("Cannot move a folder into its own descendant.");
          }
          const subRows = await db`
            WITH RECURSIVE sub AS (
              SELECT id, 1 AS h FROM public.collections WHERE id = ${id}::uuid
              UNION ALL
              SELECT c.id, s.h + 1
              FROM public.collections c
              JOIN sub s ON c.parent_id = s.id
              WHERE s.h < 10
            )
            SELECT COALESCE(MAX(h), 1)::int AS max_h FROM sub
          `;
          const subHeight = Number(subRows[0]?.max_h ?? 1);
          if (parentDepth + subHeight > MAX_COLLECTION_DEPTH) {
            throw validationError("Moving this folder would exceed the maximum depth of 3.");
          }
          nextParent = p;
        }
      }
      const updatedRows = await db`
        UPDATE public.collections
        SET name = ${nextName}, color = ${nextColor}, parent_id = ${nextParent}::uuid, updated_at = now()
        WHERE id = ${id}::uuid
        RETURNING id::text AS id, user_id, organization_id::text AS organization_id,
                  parent_id::text AS parent_id, name, color, created_at, updated_at
      `;
      const updated = updatedRows[0];
      if (!updated) throw notFound("Folder not found.");
      return mapCollectionRow(updated);
    } catch (err) {
      throw mapPostgresError(err, "Folder not found.");
    }
  }
  async delete(tx, userId, orgId, id) {
    if (!isUUID(id)) {
      throw badRequest("Invalid folder ID.");
    }
    try {
      const rows = await tx`
        SELECT parent_id::text AS parent_id
        FROM public.collections
        WHERE id = ${id}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
        LIMIT 1
      `;
      if (rows.length === 0) {
        throw notFound("Folder not found.");
      }
      const parentId = rows[0].parent_id;
      await tx`
        UPDATE public.collections
        SET parent_id = ${parentId}::uuid, updated_at = now()
        WHERE parent_id = ${id}::uuid
      `;
      await tx`
        UPDATE public.flipbooks
        SET collection_id = NULL, updated_at = now()
        WHERE collection_id = ${id}::uuid
      `;
      await tx`DELETE FROM public.collections WHERE id = ${id}::uuid`;
    } catch (err) {
      throw mapPostgresError(err, "Folder not found.");
    }
  }
  async moveFlipbooks(tx, userId, orgId, flipbookIds, collectionId) {
    if (flipbookIds.length === 0 || flipbookIds.length > 100) {
      throw validationError("Provide between 1 and 100 flipbook IDs.");
    }
    for (const bid of flipbookIds) {
      if (!isUUID(bid)) throw badRequest("Invalid flipbook ID.");
    }
    const cleanTarget = collectionId && collectionId.trim() ? collectionId.trim() : null;
    if (cleanTarget && !isUUID(cleanTarget)) {
      throw badRequest("Invalid folder ID.");
    }
    try {
      if (cleanTarget) {
        const existsRows = await tx`
          SELECT EXISTS(
            SELECT 1 FROM public.collections
            WHERE id = ${cleanTarget}::uuid AND (
              (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
              OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
            )
          ) AS exists
        `;
        if (!existsRows[0]?.exists) {
          throw forbidden(
            ErrorCodes.Forbidden,
            "Target folder does not belong to your workspace."
          );
        }
      }
      const res = await tx`
        UPDATE public.flipbooks
        SET collection_id = ${cleanTarget}::uuid, updated_at = now()
        WHERE id = ANY(${toPgUuidArray(flipbookIds)}::uuid[]) AND deleted_at IS NULL AND (
          (${orgId} <> '' AND (workspace_id = NULLIF(${orgId}, '')::uuid OR org_id = NULLIF(${orgId}, '')::uuid))
          OR (${orgId} = '' AND user_id = ${userId} AND org_id IS NULL)
        )
      `;
      const count = res.count;
      if (count !== flipbookIds.length) {
        throw forbidden(
          ErrorCodes.Forbidden,
          "One or more flipbooks do not belong to your workspace."
        );
      }
      return count;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
};

// src/http/handlers/collectionHandler.ts
var collectionRepo = new CollectionRepo();
var createCollectionSchema = external_exports.object({
  name: external_exports.string().optional().default(""),
  color: external_exports.string().optional().default("blue"),
  parentId: external_exports.string().nullable().optional()
});
var moveEbooksSchema = external_exports.object({
  ebookIds: external_exports.array(external_exports.string()).optional().default([]),
  collectionId: external_exports.string().nullable().optional()
});
async function handleListCollections(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const sql = c.get("getSql")();
  const t0 = performance.now();
  const result = await withWorkspaceTx(
    sql,
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, false);
      return collectionRepo.list(tx, identity.clerkUserId, orgId);
    }
  );
  c.get("stages").record("collections_db", performance.now() - t0);
  return writeJson(c, 200, result);
}
__name(handleListCollections, "handleListCollections");
async function handleCreateCollection(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const raw2 = await decodeJson(c.req.raw, 64 * 1024, true);
  const parsed = createCollectionSchema.safeParse(raw2);
  const body = parsed.success ? parsed.data : { name: "", color: "blue", parentId: null };
  const created = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return collectionRepo.create(tx, identity.clerkUserId, orgId, body.parentId, body.name, body.color);
    }
  );
  return writeJson(c, 201, created);
}
__name(handleCreateCollection, "handleCreateCollection");
async function handleUpdateCollection(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const colId = c.req.param("id") ?? "";
  if (!isUUID(colId)) throw badRequest("Invalid folder ID.");
  const raw2 = await decodeJson(c.req.raw, 64 * 1024, false);
  const name = typeof raw2.name === "string" ? raw2.name : void 0;
  const color = typeof raw2.color === "string" ? raw2.color : void 0;
  const setParent = Object.prototype.hasOwnProperty.call(raw2, "parentId");
  const parentId = typeof raw2.parentId === "string" ? raw2.parentId : null;
  const updated = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return collectionRepo.update(tx, identity.clerkUserId, orgId, colId, {
        name,
        color,
        parentId,
        setParent
      });
    }
  );
  return writeJson(c, 200, updated);
}
__name(handleUpdateCollection, "handleUpdateCollection");
async function handleDeleteCollection(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const colId = c.req.param("id") ?? "";
  if (!isUUID(colId)) throw badRequest("Invalid folder ID.");
  await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      await collectionRepo.delete(tx, identity.clerkUserId, orgId, colId);
    }
  );
  return writeNoContent(c);
}
__name(handleDeleteCollection, "handleDeleteCollection");
async function handleMoveEbooks(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const raw2 = await decodeJson(c.req.raw, 128 * 1024, true);
  const parsed = moveEbooksSchema.safeParse(raw2);
  const body = parsed.success ? parsed.data : { ebookIds: [], collectionId: null };
  const movedCount = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return collectionRepo.moveFlipbooks(
        tx,
        identity.clerkUserId,
        orgId,
        body.ebookIds,
        body.collectionId
      );
    }
  );
  return writeJson(c, 200, { movedCount });
}
__name(handleMoveEbooks, "handleMoveEbooks");

// src/domain/editorConfig.ts
var HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
var VALID_PAGE_EFFECT_MODES = /* @__PURE__ */ new Set([
  "magazine",
  "book",
  "hardcover_3d",
  "realistic_curl",
  "album",
  "slider",
  "coverflow",
  "cards",
  "one_page",
  "onepage",
  "vertical_flip",
  "scroll",
  "editorial_fade"
]);
function validateAndNormalizeEditorConfig(config, pageCount) {
  const version = config.version > 0 ? config.version : 2;
  const title = (config.titleCard.title ?? "").trim();
  const subtitle = (config.titleCard.subtitle ?? "").trim();
  if (title.length > 140) {
    throw validationError("Title must be 140 characters or fewer.");
  }
  if (subtitle.length > 180) {
    throw validationError("Subtitle must be 180 characters or fewer.");
  }
  const showFloatingTitleCard = config.titleCard.visible !== void 0 ? Boolean(config.titleCard.visible) : Boolean(config.titleCard.showFloatingTitleCard);
  const alignment = config.titleCard.alignment === "center" ? "center" : "left";
  const mode = config.pageEffect.mode || "magazine";
  if (!VALID_PAGE_EFFECT_MODES.has(mode)) {
    throw validationError(`Invalid page effect mode "${mode}".`);
  }
  const flipSpeedMs = config.pageEffect.flipSpeedMs === 0 ? 620 : config.pageEffect.flipSpeedMs;
  if (flipSpeedMs < 250 || flipSpeedMs > 1400) {
    throw validationError("flipSpeedMs must be between 250 and 1400.");
  }
  const readingDirection = config.pageEffect.readingDirection === "rtl" ? "rtl" : "ltr";
  const paperHardness = config.pageEffect.paperHardness === "soft" || config.pageEffect.paperHardness === "stiff" ? config.pageEffect.paperHardness : "medium";
  const paperFinish = config.pageEffect.paperFinish === "matte" || config.pageEffect.paperFinish === "glossy" ? config.pageEffect.paperFinish : "satin";
  const bgType = config.background.type === "gradient" || config.background.type === "image" ? config.background.type : "solid";
  const bgColor = config.background.color || "#EDF1F5";
  if (!HEX_COLOR_RE.test(bgColor)) {
    throw validationError("background.color must be a 6-digit hex color.");
  }
  const imageFit = config.background.imageFit === "contain" ? "contain" : "cover";
  if (config.background.blurPx < 0 || config.background.blurPx > 20) {
    throw validationError("background.blurPx must be between 0 and 20.");
  }
  if (config.background.overlayOpacity < 0 || config.background.overlayOpacity > 0.6) {
    throw validationError("background.overlayOpacity must be between 0 and 0.6.");
  }
  const logoPos = config.logo.position === "top-right" || config.logo.position === "bottom-left" || config.logo.position === "bottom-right" ? config.logo.position : "top-left";
  const logoSize = config.logo.size === "sm" || config.logo.size === "lg" ? config.logo.size : "md";
  const defaultWidth = logoSize === "sm" ? 84 : logoSize === "lg" ? 148 : 112;
  const widthPx = !config.logo.widthPx ? defaultWidth : config.logo.widthPx;
  if (widthPx < 48 || widthPx > 260) {
    throw validationError("logo.widthPx must be between 48 and 260.");
  }
  const linkUrl = (config.logo.linkUrl ?? "").trim();
  if (linkUrl) {
    const lower = linkUrl.toLowerCase();
    if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("vbscript:")) {
      throw validationError("logo.linkUrl must use http:// or https://.");
    }
    let parsed;
    try {
      parsed = new URL(linkUrl);
    } catch {
      throw validationError("logo.linkUrl must be a valid http:// or https:// URL.");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:" || !parsed.host) {
      throw validationError("logo.linkUrl must be a valid http:// or https:// URL.");
    }
  }
  const maxPage = pageCount >= 1 ? pageCount : 1e4;
  const toc = (config.toc ?? []).map((item) => {
    const itemTitle = (item.title ?? "").trim();
    if (!itemTitle || itemTitle.length > 100) {
      throw validationError("Each TOC item title must be 1 to 100 characters.");
    }
    if (item.pageNumber < 1 || item.pageNumber > maxPage) {
      throw validationError(`TOC pageNumber must be between 1 and ${maxPage}.`);
    }
    return {
      ...item,
      title: itemTitle,
      level: item.level === 1 ? 1 : 0
    };
  });
  if (config.backgroundAudio.volume < 0 || config.backgroundAudio.volume > 1) {
    throw validationError("backgroundAudio.volume must be between 0 and 1.");
  }
  return {
    ...config,
    version,
    titleCard: { ...config.titleCard, title, subtitle, showFloatingTitleCard, alignment },
    pageEffect: { ...config.pageEffect, mode, flipSpeedMs, readingDirection, paperHardness, paperFinish },
    background: { ...config.background, type: bgType, color: bgColor, imageFit },
    logo: { ...config.logo, position: logoPos, size: logoSize, widthPx, linkUrl },
    toc
  };
}
__name(validateAndNormalizeEditorConfig, "validateAndNormalizeEditorConfig");

// src/media/vault.ts
var MediaKinds = {
  Logo: "logo",
  Background: "background",
  Audio: "audio",
  HotspotImage: "hotspot_image",
  HotspotVideo: "hotspot_video"
};
var MEDIA_VAULT_SPECS = {
  [MediaKinds.Logo]: {
    maxBytes: 2 * 1024 * 1024,
    folder: "logos",
    mimeToExt: {
      "image/png": "png",
      "image/jpeg": "jpg",
      "image/jpg": "jpg",
      "image/webp": "webp"
    }
  },
  [MediaKinds.Background]: {
    maxBytes: 10 * 1024 * 1024,
    folder: "backgrounds",
    mimeToExt: {
      "image/png": "png",
      "image/jpeg": "jpg",
      "image/jpg": "jpg",
      "image/webp": "webp"
    }
  },
  [MediaKinds.Audio]: {
    maxBytes: 15 * 1024 * 1024,
    folder: "audio",
    mimeToExt: {
      "audio/mpeg": "mp3",
      "audio/mp3": "mp3",
      "audio/ogg": "ogg",
      "audio/mp4": "m4a",
      "audio/x-m4a": "m4a",
      "audio/aac": "aac",
      "audio/wav": "wav",
      "audio/x-wav": "wav"
    }
  },
  [MediaKinds.HotspotImage]: {
    maxBytes: 10 * 1024 * 1024,
    folder: "hotspots",
    mimeToExt: {
      "image/png": "png",
      "image/jpeg": "jpg",
      "image/jpg": "jpg",
      "image/webp": "webp",
      "image/gif": "gif"
    }
  },
  [MediaKinds.HotspotVideo]: {
    maxBytes: 50 * 1024 * 1024,
    folder: "hotspots",
    mimeToExt: {
      "video/mp4": "mp4",
      "video/webm": "webm"
    }
  }
};
function validateVaultSpec(kind, mimeType, sizeBytes) {
  const k = kind.trim().toLowerCase();
  const spec = MEDIA_VAULT_SPECS[k];
  if (!spec) {
    throw badRequest("Unsupported media asset kind.");
  }
  const rawMt = (mimeType.split(";")[0] ?? "").trim().toLowerCase();
  if (rawMt === "image/svg+xml" || rawMt.includes("svg") || rawMt.includes("html") || rawMt.includes("javascript")) {
    throw badRequest("SVG and scriptable files are not permitted in the Media Vault.");
  }
  const ext = spec.mimeToExt[rawMt];
  if (!ext) {
    throw badRequest(`Unsupported MIME type "${rawMt}" for ${k}.`);
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > spec.maxBytes) {
    throw new AppError({
      status: 413,
      code: ErrorCodes.PayloadTooLarge,
      message: `File size exceeds ${spec.maxBytes / (1024 * 1024)} MB limit for ${k}.`
    });
  }
  let normalizedMime = rawMt;
  if (rawMt === "image/jpg") normalizedMime = "image/jpeg";
  else if (rawMt === "audio/mp3") normalizedMime = "audio/mpeg";
  else if (rawMt === "audio/x-m4a") normalizedMime = "audio/mp4";
  else if (rawMt === "audio/x-wav") normalizedMime = "audio/wav";
  return { kind: k, ext, normalizedMime, spec };
}
__name(validateVaultSpec, "validateVaultSpec");
function buildVaultKey(scopeId, kind, ext) {
  const spec = MEDIA_VAULT_SPECS[kind.trim().toLowerCase()];
  if (!spec) {
    throw badRequest("Unsupported media asset kind.");
  }
  const cleanScope = scopeId.trim();
  if (!cleanScope || cleanScope.includes("..") || cleanScope.includes("/") || cleanScope.includes("\\")) {
    throw badRequest("Invalid workspace scope.");
  }
  const cleanExt = ext.trim().toLowerCase().replace(/^\.+/, "");
  return `workspaces/${cleanScope}/media/${spec.folder}/${newUUIDv4()}.${cleanExt}`;
}
__name(buildVaultKey, "buildVaultKey");
function sanitizeFilename(name) {
  const normalized = name.trim().replace(/\\/g, "/");
  const base = normalized.split("/").pop() ?? "";
  if (!base || base === ".") return "asset";
  return base.length > 200 ? base.slice(0, 200) : base;
}
__name(sanitizeFilename, "sanitizeFilename");
function asciiMatch(header, offset, pattern) {
  if (header.length < offset + pattern.length) return false;
  for (let i = 0; i < pattern.length; i++) {
    if (header[offset + i] !== pattern.charCodeAt(i)) return false;
  }
  return true;
}
__name(asciiMatch, "asciiMatch");
function bytesMatch(header, offset, expected) {
  if (header.length < offset + expected.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (header[offset + i] !== expected[i]) return false;
  }
  return true;
}
__name(bytesMatch, "bytesMatch");
function verifyMagicBytes(kind, header) {
  if (header.length < 4) return { detectedMime: "", valid: false };
  const sampleText = new TextDecoder("latin1").decode(header).toLowerCase();
  if (sampleText.includes("<script") || sampleText.includes("<svg") || sampleText.includes("onload=") || bytesMatch(header, 0, [77, 90]) || bytesMatch(header, 0, [127, 69, 76, 70])) {
    return { detectedMime: "", valid: false };
  }
  const k = kind.trim().toLowerCase();
  if (k === MediaKinds.Logo || k === MediaKinds.Background || k === MediaKinds.HotspotImage) {
    if (bytesMatch(header, 0, [137, 80, 78, 71, 13, 10, 26, 10])) {
      return { detectedMime: "image/png", valid: true };
    }
    if (bytesMatch(header, 0, [255, 216, 255])) {
      return { detectedMime: "image/jpeg", valid: true };
    }
    if (asciiMatch(header, 0, "RIFF") && asciiMatch(header, 8, "WEBP")) {
      return { detectedMime: "image/webp", valid: true };
    }
    if (k === MediaKinds.HotspotImage && (asciiMatch(header, 0, "GIF87a") || asciiMatch(header, 0, "GIF89a"))) {
      return { detectedMime: "image/gif", valid: true };
    }
    return { detectedMime: "", valid: false };
  }
  if (k === MediaKinds.Audio) {
    if (asciiMatch(header, 0, "ID3") || header[0] === 255 && (header[1] & 224) === 224) {
      return { detectedMime: "audio/mpeg", valid: true };
    }
    if (asciiMatch(header, 0, "OggS")) {
      return { detectedMime: "audio/ogg", valid: true };
    }
    if (asciiMatch(header, 0, "RIFF") && asciiMatch(header, 8, "WAVE")) {
      return { detectedMime: "audio/wav", valid: true };
    }
    if (asciiMatch(header, 4, "ftyp")) {
      return { detectedMime: "audio/mp4", valid: true };
    }
    return { detectedMime: "", valid: false };
  }
  if (k === MediaKinds.HotspotVideo) {
    if (asciiMatch(header, 4, "ftyp")) {
      return { detectedMime: "video/mp4", valid: true };
    }
    if (bytesMatch(header, 0, [26, 69, 223, 163])) {
      return { detectedMime: "video/webm", valid: true };
    }
    return { detectedMime: "", valid: false };
  }
  return { detectedMime: "", valid: false };
}
__name(verifyMagicBytes, "verifyMagicBytes");

// src/platform/r2/keys.ts
var SAFE_SEGMENT_RE = /[^a-zA-Z0-9_-]/g;
function buildTenantObjectKey(workspaceId, category, ext) {
  const cleanWs = workspaceId.trim().replace(SAFE_SEGMENT_RE, "_");
  const cleanCat = category.trim().replace(SAFE_SEGMENT_RE, "_");
  if (!cleanWs || !cleanCat) {
    throw badRequest("workspaceId and category are required for object key");
  }
  const normalizedExt = ext && !ext.startsWith(".") ? `.${ext}` : ext;
  return `tenants/${cleanWs}/${cleanCat}/${newUUIDv4()}${normalizedExt.toLowerCase()}`;
}
__name(buildTenantObjectKey, "buildTenantObjectKey");
function sanitizeKey(raw2) {
  if (!raw2 || raw2.includes("\0")) {
    throw badRequest("Invalid object key");
  }
  if (raw2.includes("..")) {
    throw badRequest("Invalid object key");
  }
  const parts = raw2.split("/").filter((segment) => segment.length > 0 && segment !== ".");
  if (parts.length === 0) {
    throw badRequest("Invalid object key");
  }
  const cleaned = parts.join("/");
  if (cleaned.startsWith("..") || cleaned.includes("..")) {
    throw badRequest("Invalid object key");
  }
  return cleaned;
}
__name(sanitizeKey, "sanitizeKey");

// src/repository/flipbookRepo.ts
function toIso6(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso6, "toIso");
function parseObject(value) {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof value === "object" && !Array.isArray(value) ? value : {};
}
__name(parseObject, "parseObject");
function parseArray(value) {
  if (!value) return [];
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return Array.isArray(value) ? value : [];
}
__name(parseArray, "parseArray");
function getOrInitMap(parent, key) {
  const existing = parent[key];
  if (existing && typeof existing === "object" && !Array.isArray(existing)) {
    return existing;
  }
  const created = {};
  parent[key] = created;
  return created;
}
__name(getOrInitMap, "getOrInitMap");
function setDefaultKey(map, key, value) {
  if (map[key] === void 0 || map[key] === null) {
    map[key] = value;
  }
}
__name(setDefaultKey, "setDefaultKey");
function ensureFlipbookSettingsDefaults(fb) {
  if (!fb.settings || typeof fb.settings !== "object") {
    fb.settings = {};
  }
  const branding = getOrInitMap(fb.settings, "branding");
  setDefaultKey(branding, "showWatermark", false);
  const look = getOrInitMap(fb.settings, "lookAndFeel");
  setDefaultKey(look, "flipEffect", "magazine");
  setDefaultKey(look, "hardCover", true);
  setDefaultKey(look, "shadows", true);
  setDefaultKey(look, "cornerCurl", true);
  setDefaultKey(look, "sound", true);
  setDefaultKey(look, "backgroundType", "color");
  setDefaultKey(look, "backgroundColor", "#EDF1F5");
  setDefaultKey(look, "backgroundGradient", "");
  const nav = getOrInitMap(fb.settings, "navigation");
  setDefaultKey(nav, "direction", "ltr");
  setDefaultKey(nav, "toolbarPosition", "bottom");
  setDefaultKey(nav, "allowDownload", fb.allowDownload);
  setDefaultKey(nav, "allowPrint", fb.allowPrint);
  setDefaultKey(nav, "allowShare", true);
  setDefaultKey(nav, "allowFullscreen", true);
  setDefaultKey(nav, "allowZoom", true);
  setDefaultKey(nav, "showThumbnails", true);
  setDefaultKey(nav, "showToc", true);
  setDefaultKey(nav, "showSearch", true);
  setDefaultKey(nav, "autoFlip", false);
  setDefaultKey(nav, "autoFlipDelay", 5);
  const lead = getOrInitMap(fb.settings, "leadCapture");
  setDefaultKey(lead, "enabled", false);
  setDefaultKey(lead, "promptPage", 2);
}
__name(ensureFlipbookSettingsDefaults, "ensureFlipbookSettingsDefaults");
function normalizeFlipbook(fb) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  fb.id = fb.id || newUUIDv4();
  fb.title = fb.title?.trim() || "Untitled Flipbook";
  fb.slug = fb.slug?.trim() || slugify(fb.title, "flipbook");
  fb.visibility = fb.visibility || "private";
  if (!fb.publishStatus) {
    fb.publishStatus = fb.visibility === "public" ? "published" : "draft";
  }
  fb.processingStatus = fb.processingStatus || "ready";
  fb.accessMode = fb.accessMode || "public_link";
  fb.allowedEmbedOrigins = Array.isArray(fb.allowedEmbedOrigins) ? fb.allowedEmbedOrigins : [];
  fb.pages = Array.isArray(fb.pages) ? fb.pages : [];
  fb.pageManifest = Array.isArray(fb.pageManifest) ? fb.pageManifest : [];
  fb.styleConfig = fb.styleConfig ?? {};
  fb.leadFormConfig = fb.leadFormConfig ?? {};
  fb.readerInputConfig = fb.readerInputConfig ?? {};
  ensureFlipbookSettingsDefaults(fb);
  fb.createdAt = fb.createdAt || now;
  fb.updatedAt = now;
  fb.version = fb.version >= 1 ? fb.version : 1;
  fb.viewsCount = Math.max(fb.viewsCount ?? 0, fb.views ?? 0);
  fb.views = fb.viewsCount;
  return fb;
}
__name(normalizeFlipbook, "normalizeFlipbook");
function sanitizePublicFlipbook(fb) {
  return {
    ...fb,
    userId: "",
    createdBy: "",
    workspaceId: "",
    orgId: null,
    r2Prefix: null
  };
}
__name(sanitizePublicFlipbook, "sanitizePublicFlipbook");
function mapFlipbookRow(row, usePageCountStub = false) {
  const pageCount = Number(row.page_count ?? 0);
  const pages = usePageCountStub ? Array.from({ length: Math.max(0, pageCount) }, (_, i) => ({ pageNumber: i + 1 })) : parseArray(row.pages);
  const fb = {
    id: row.id,
    userId: row.user_id || "",
    workspaceId: row.workspace_id || "",
    orgId: row.org_id,
    collectionId: row.collection_id,
    slug: row.slug || "",
    title: row.title || "Untitled Flipbook",
    subtitle: row.subtitle || "",
    description: row.description || "",
    storagePath: row.storage_path,
    thumbnailUrl: row.thumbnail_url,
    manifestUrl: row.manifest_url,
    r2Prefix: row.r2_prefix,
    processingStatus: row.processing_status || "ready",
    pages,
    pageManifest: usePageCountStub ? [] : parseArray(row.page_manifest),
    settings: parseObject(row.settings),
    styleConfig: parseObject(row.style_config),
    leadFormConfig: parseObject(row.lead_form_config),
    readerInputConfig: parseObject(row.reader_input_config),
    visibility: row.visibility || "private",
    publishStatus: row.publish_status || "draft",
    accessMode: row.access_mode || "public_link",
    allowedEmbedOrigins: Array.isArray(row.allowed_embed_origins) ? row.allowed_embed_origins : [],
    passwordProtected: Boolean(row.password_protected),
    allowDownload: Boolean(row.allow_download),
    allowPrint: Boolean(row.allow_print),
    allowAiAssistant: true,
    sizeBytes: Number(row.size_bytes ?? 0),
    views: Number(row.views_count ?? 0),
    viewsCount: Number(row.views_count ?? 0),
    version: Math.max(1, Number(row.version ?? 1)),
    createdAt: toIso6(row.created_at),
    updatedAt: toIso6(row.updated_at)
  };
  if (row.categories_json !== void 0) {
    fb.categories = parseArray(row.categories_json);
  }
  ensureFlipbookSettingsDefaults(fb);
  return fb;
}
__name(mapFlipbookRow, "mapFlipbookRow");
var FlipbookRepo = class {
  static {
    __name(this, "FlipbookRepo");
  }
  async list(db, opts) {
    const statusFilter = opts.status.trim().toLowerCase();
    const search = opts.search.trim().toLowerCase();
    const rawCol = opts.collectionId.trim();
    const colFilter = rawCol.toLowerCase() === "all" ? "" : rawCol;
    const catFilter = isUUID(opts.categoryId.trim()) ? opts.categoryId.trim() : "";
    const maxRows = opts.limit > 0 ? Math.min(opts.limit, 200) : 200;
    const page = Math.max(opts.page, 1);
    const offsetRows = opts.limit > 0 ? (page - 1) * maxRows : 0;
    const params = [];
    const addParam = /* @__PURE__ */ __name((val, cast) => {
      params.push(val);
      return `$${params.length}::${cast}`;
    }, "addParam");
    const conds = ["deleted_at IS NULL"];
    if (opts.mine && opts.userId) {
      const u = addParam(opts.userId, "text");
      conds.push(
        `(user_id = ${u} OR workspace_id IN (SELECT workspace_id FROM public.workspace_members WHERE user_id = ${u} AND status = 'active'))`
      );
    } else if (opts.userId) {
      const u = addParam(opts.userId, "text");
      conds.push(
        `(visibility = 'public' OR user_id = ${u} OR workspace_id IN (SELECT workspace_id FROM public.workspace_members WHERE user_id = ${u} AND status = 'active'))`
      );
    } else {
      conds.push("visibility = 'public'");
    }
    if (statusFilter && statusFilter !== "all") {
      const s = addParam(statusFilter, "text");
      conds.push(`(lower(visibility) = ${s} OR lower(publish_status) = ${s})`);
    }
    if (search) {
      const q = addParam(search, "text");
      conds.push(
        `(COALESCE(title,'') ILIKE '%' || ${q} || '%' OR COALESCE(description,'') ILIKE '%' || ${q} || '%')`
      );
    }
    if (colFilter === "unfiled") {
      conds.push("collection_id IS NULL");
    } else if (colFilter && isUUID(colFilter)) {
      const c = addParam(colFilter, "uuid");
      conds.push(`collection_id = ${c}`);
    }
    if (catFilter) {
      const cat = addParam(catFilter, "uuid");
      conds.push(
        `EXISTS (SELECT 1 FROM public.ebook_categories ec WHERE ec.ebook_id = flipbooks.id AND ec.category_id = ${cat})`
      );
    }
    const limitParam = addParam(maxRows, "int");
    const offsetParam = addParam(offsetRows, "int");
    const query = `
      SELECT id::text AS id, COALESCE(user_id,'') AS user_id, COALESCE(workspace_id::text,'') AS workspace_id,
             org_id::text AS org_id, collection_id::text AS collection_id, COALESCE(slug,'') AS slug,
             COALESCE(title,'Untitled Flipbook') AS title, COALESCE(subtitle,'') AS subtitle,
             COALESCE(description,'') AS description, storage_path, thumbnail_url,
             manifest_url, r2_prefix, COALESCE(processing_status,'ready') AS processing_status,
             CASE
               WHEN jsonb_typeof(page_manifest) = 'array' AND jsonb_array_length(page_manifest) > 0 THEN jsonb_array_length(page_manifest)
               WHEN pg_column_size(pages) < 65536 AND jsonb_typeof(pages) = 'array' THEN jsonb_array_length(pages)
               ELSE 0
             END AS page_count,
             COALESCE(settings,'{}'::jsonb) AS settings, COALESCE(style_config,'{}'::jsonb) AS style_config,
             COALESCE(visibility,'private') AS visibility, COALESCE(publish_status,'draft') AS publish_status,
             COALESCE(access_mode,'public_link') AS access_mode,
             COALESCE(allowed_embed_origins,'{}'::text[]) AS allowed_embed_origins,
             COALESCE(password_protected,false) AS password_protected,
             NOT COALESCE(disable_download,false) AS allow_download,
             NOT COALESCE(disable_print,false) AS allow_print,
             COALESCE(size_bytes,0) AS size_bytes,
             COALESCE(views_count,views,0) AS views_count,
             COALESCE(version,1) AS version,
             COALESCE(created_at, now()) AS created_at,
             COALESCE(updated_at, now()) AS updated_at,
             COUNT(*) OVER()::int AS total_count,
             COALESCE((
               SELECT jsonb_agg(jsonb_build_object('id', c.id::text, 'name', c.name, 'slug', c.slug, 'color', c.color) ORDER BY lower(c.name) ASC)
               FROM public.ebook_categories ec
               JOIN public.categories c ON c.id = ec.category_id
               WHERE ec.ebook_id = flipbooks.id
             ), '[]'::jsonb) AS categories_json
      FROM public.flipbooks
      WHERE ${conds.join(" AND ")}
      ORDER BY created_at DESC
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `;
    try {
      const rows = await db.unsafe(query, params);
      const items = rows.map((row) => mapFlipbookRow(row, true));
      const total = rows[0] ? Number(rows[0].total_count ?? items.length) : 0;
      return { items, total };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async verifyOwnerId(db, idOrSlug, userId) {
    const clean = idOrSlug.trim();
    if (!clean) throw notFound("Flipbook not found.");
    try {
      const rows = isUUID(clean) ? await db`
            SELECT id::text AS id, COALESCE(user_id,'') AS user_id
            FROM public.flipbooks
            WHERE deleted_at IS NULL AND id = ${clean}::uuid
            LIMIT 1
          ` : await db`
            SELECT id::text AS id, COALESCE(user_id,'') AS user_id
            FROM public.flipbooks
            WHERE deleted_at IS NULL AND slug = ${clean}
            LIMIT 1
          `;
      const row = rows[0];
      if (!row || row.user_id !== userId) {
        throw notFound("Flipbook not found.");
      }
      return row.id;
    } catch (err) {
      throw mapPostgresError(err, "Flipbook not found.");
    }
  }
  async getByIdOrSlugWithSecret(db, idOrSlug) {
    const clean = idOrSlug.trim();
    if (!clean) throw notFound("Flipbook not found.");
    try {
      const rows = isUUID(clean) ? await db`
            SELECT id::text AS id, COALESCE(user_id,'') AS user_id, COALESCE(workspace_id::text,'') AS workspace_id,
                   org_id::text AS org_id, collection_id::text AS collection_id, COALESCE(slug,'') AS slug,
                   title, COALESCE(subtitle,'') AS subtitle, COALESCE(description,'') AS description,
                   storage_path, thumbnail_url, manifest_url, r2_prefix,
                   COALESCE(processing_status,'ready') AS processing_status,
                   COALESCE(pages,'[]'::jsonb) AS pages, COALESCE(page_manifest,'[]'::jsonb) AS page_manifest,
                   COALESCE(settings,'{}'::jsonb) AS settings, COALESCE(style_config,'{}'::jsonb) AS style_config,
                   COALESCE(lead_form_config,'{}'::jsonb) AS lead_form_config,
                   COALESCE(reader_input_config,'{}'::jsonb) AS reader_input_config,
                   COALESCE(visibility,'private') AS visibility, COALESCE(publish_status,'draft') AS publish_status,
                   COALESCE(access_mode,'public_link') AS access_mode,
                   COALESCE(allowed_embed_origins,'{}'::text[]) AS allowed_embed_origins,
                   COALESCE(passcode_hash,'') AS passcode_hash,
                   COALESCE(password_protected,false) AS password_protected,
                   NOT COALESCE(disable_download,false) AS allow_download,
                   NOT COALESCE(disable_print,false) AS allow_print,
                   COALESCE(size_bytes,0) AS size_bytes,
                   COALESCE(views_count,views,0) AS views_count,
                   COALESCE(version,1) AS version,
                   created_at, updated_at
            FROM public.flipbooks
            WHERE deleted_at IS NULL AND id = ${clean}::uuid
            LIMIT 1
          ` : await db`
            SELECT id::text AS id, COALESCE(user_id,'') AS user_id, COALESCE(workspace_id::text,'') AS workspace_id,
                   org_id::text AS org_id, collection_id::text AS collection_id, COALESCE(slug,'') AS slug,
                   title, COALESCE(subtitle,'') AS subtitle, COALESCE(description,'') AS description,
                   storage_path, thumbnail_url, manifest_url, r2_prefix,
                   COALESCE(processing_status,'ready') AS processing_status,
                   COALESCE(pages,'[]'::jsonb) AS pages, COALESCE(page_manifest,'[]'::jsonb) AS page_manifest,
                   COALESCE(settings,'{}'::jsonb) AS settings, COALESCE(style_config,'{}'::jsonb) AS style_config,
                   COALESCE(lead_form_config,'{}'::jsonb) AS lead_form_config,
                   COALESCE(reader_input_config,'{}'::jsonb) AS reader_input_config,
                   COALESCE(visibility,'private') AS visibility, COALESCE(publish_status,'draft') AS publish_status,
                   COALESCE(access_mode,'public_link') AS access_mode,
                   COALESCE(allowed_embed_origins,'{}'::text[]) AS allowed_embed_origins,
                   COALESCE(passcode_hash,'') AS passcode_hash,
                   COALESCE(password_protected,false) AS password_protected,
                   NOT COALESCE(disable_download,false) AS allow_download,
                   NOT COALESCE(disable_print,false) AS allow_print,
                   COALESCE(size_bytes,0) AS size_bytes,
                   COALESCE(views_count,views,0) AS views_count,
                   COALESCE(version,1) AS version,
                   created_at, updated_at
            FROM public.flipbooks
            WHERE deleted_at IS NULL AND slug = ${clean}
            LIMIT 1
          `;
      const row = rows[0];
      if (!row) throw notFound("Flipbook not found.");
      return {
        flipbook: mapFlipbookRow(row, false),
        passwordHash: row.passcode_hash || ""
      };
    } catch (err) {
      throw mapPostgresError(err, "Flipbook not found.");
    }
  }
  async getByIdOrSlug(db, idOrSlug) {
    const res = await this.getByIdOrSlugWithSecret(db, idOrSlug);
    return res.flipbook;
  }
  async enforceFreeQuota(tx, userId, orgId) {
    if (orgId) return;
    await tx`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
    const planRows = await tx`
      SELECT COALESCE(plan_tier, 'free') AS plan_tier
      FROM public.profiles
      WHERE id = ${userId}
      LIMIT 1
    `;
    const countRows = await tx`
      SELECT COUNT(*)::int AS active_count
      FROM public.flipbooks
      WHERE user_id = ${userId} AND deleted_at IS NULL
    `;
    const plan = planRows[0]?.plan_tier ?? "free";
    const activeCount = Number(countRows[0]?.active_count ?? 0);
    if (plan === "free" && activeCount >= 3) {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        "Free plan limit of 3 books reached. Please upgrade to Standard or Enterprise."
      );
    }
  }
  async create(db, input, passwordHash = "") {
    const fb = normalizeFlipbook({ ...input });
    const createdBy = fb.createdBy || fb.userId || "";
    const wsId = fb.workspaceId || "";
    const orgId = fb.orgId ?? null;
    const collectionId = fb.collectionId && isUUID(fb.collectionId) ? fb.collectionId : null;
    try {
      await db`
        INSERT INTO public.flipbooks (
          id, user_id, workspace_id, org_id, collection_id, created_by, slug, title, subtitle, description,
          storage_path, thumbnail_url, manifest_url, r2_prefix, processing_status,
          pages, page_manifest, settings, style_config, lead_form_config, reader_input_config,
          visibility, publish_status, access_mode, allowed_embed_origins,
          passcode_hash, password_protected, disable_download, disable_print, size_bytes, views, views_count,
          created_at, updated_at
        ) VALUES (
          ${fb.id}::uuid,
          ${fb.userId || ""},
          COALESCE(NULLIF(${wsId}, '')::uuid, (SELECT id FROM public.workspaces WHERE owner_user_id = ${fb.userId || ""} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)),
          ${orgId},
          ${collectionId}::uuid,
          ${createdBy},
          ${fb.slug},
          ${fb.title},
          ${fb.subtitle ?? ""},
          ${fb.description ?? ""},
          ${fb.storagePath ?? null},
          ${fb.thumbnailUrl ?? null},
          ${fb.manifestUrl ?? null},
          ${fb.r2Prefix ?? null},
          ${fb.processingStatus ?? "ready"},
          ${JSON.stringify(fb.pages)}::jsonb,
          ${JSON.stringify(fb.pageManifest ?? [])}::jsonb,
          ${JSON.stringify(fb.settings)}::jsonb,
          ${JSON.stringify(fb.styleConfig ?? {})}::jsonb,
          ${JSON.stringify(fb.leadFormConfig ?? {})}::jsonb,
          ${JSON.stringify(fb.readerInputConfig ?? {})}::jsonb,
          ${fb.visibility},
          ${fb.publishStatus ?? "draft"},
          ${fb.accessMode ?? "public_link"},
          ${toPgTextArray(fb.allowedEmbedOrigins)}::text[],
          NULLIF(${passwordHash}, ''),
          ${fb.passwordProtected},
          ${!fb.allowDownload},
          ${!fb.allowPrint},
          ${Math.max(0, fb.sizeBytes)},
          ${fb.views},
          ${fb.viewsCount},
          ${fb.createdAt}::timestamptz,
          ${fb.updatedAt}::timestamptz
        )
        ON CONFLICT (id) DO UPDATE SET
          slug = EXCLUDED.slug,
          title = EXCLUDED.title,
          subtitle = EXCLUDED.subtitle,
          description = EXCLUDED.description,
          storage_path = EXCLUDED.storage_path,
          thumbnail_url = EXCLUDED.thumbnail_url,
          manifest_url = EXCLUDED.manifest_url,
          r2_prefix = EXCLUDED.r2_prefix,
          processing_status = EXCLUDED.processing_status,
          pages = EXCLUDED.pages,
          page_manifest = EXCLUDED.page_manifest,
          settings = EXCLUDED.settings,
          style_config = EXCLUDED.style_config,
          lead_form_config = EXCLUDED.lead_form_config,
          reader_input_config = EXCLUDED.reader_input_config,
          visibility = EXCLUDED.visibility,
          publish_status = EXCLUDED.publish_status,
          access_mode = EXCLUDED.access_mode,
          allowed_embed_origins = EXCLUDED.allowed_embed_origins,
          passcode_hash = EXCLUDED.passcode_hash,
          password_protected = EXCLUDED.password_protected,
          disable_download = EXCLUDED.disable_download,
          disable_print = EXCLUDED.disable_print,
          size_bytes = EXCLUDED.size_bytes,
          views = EXCLUDED.views,
          views_count = EXCLUDED.views_count,
          collection_id = COALESCE(EXCLUDED.collection_id, public.flipbooks.collection_id),
          version = public.flipbooks.version + 1,
          updated_at = EXCLUDED.updated_at
      `;
      return fb;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async updateVersioned(db, idOrSlug, userId, expectedVersion, mutate) {
    const current = await this.getByIdOrSlugWithSecret(db, idOrSlug);
    if (current.flipbook.userId !== userId) {
      throw notFound("Flipbook not found.");
    }
    const prevVer = Math.max(1, current.flipbook.version);
    if (expectedVersion > 0 && prevVer !== expectedVersion) {
      throw staleVersion(
        "This flipbook was modified elsewhere. Review latest changes before saving.",
        prevVer
      );
    }
    const draft = structuredClone(current.flipbook);
    const mutation = mutate(draft, current.passwordHash);
    const nextPasswordHash = mutation && mutation.passwordHash !== void 0 ? mutation.passwordHash : current.passwordHash;
    draft.version = prevVer + 1;
    normalizeFlipbook(draft);
    try {
      const res = await db`
        UPDATE public.flipbooks SET
          slug = ${draft.slug},
          title = ${draft.title},
          subtitle = ${draft.subtitle ?? ""},
          description = ${draft.description ?? ""},
          storage_path = ${draft.storagePath ?? null},
          thumbnail_url = ${draft.thumbnailUrl ?? null},
          manifest_url = ${draft.manifestUrl ?? null},
          r2_prefix = ${draft.r2Prefix ?? null},
          processing_status = ${draft.processingStatus ?? "ready"},
          pages = ${JSON.stringify(draft.pages)}::jsonb,
          page_manifest = ${JSON.stringify(draft.pageManifest ?? [])}::jsonb,
          settings = ${JSON.stringify(draft.settings)}::jsonb,
          style_config = ${JSON.stringify(draft.styleConfig ?? {})}::jsonb,
          lead_form_config = ${JSON.stringify(draft.leadFormConfig ?? {})}::jsonb,
          reader_input_config = ${JSON.stringify(draft.readerInputConfig ?? {})}::jsonb,
          visibility = ${draft.visibility},
          publish_status = ${draft.publishStatus ?? "draft"},
          access_mode = ${draft.accessMode ?? "public_link"},
          allowed_embed_origins = ${toPgTextArray(draft.allowedEmbedOrigins)}::text[],
          passcode_hash = NULLIF(${nextPasswordHash}, ''),
          password_protected = ${draft.passwordProtected},
          disable_download = ${!draft.allowDownload},
          disable_print = ${!draft.allowPrint},
          size_bytes = ${Math.max(0, draft.sizeBytes)},
          views = ${draft.views},
          views_count = ${draft.viewsCount},
          version = ${draft.version},
          updated_at = ${draft.updatedAt}::timestamptz,
          collection_id = ${draft.collectionId && isUUID(draft.collectionId) ? draft.collectionId : null}::uuid
        WHERE id = ${draft.id}::uuid AND deleted_at IS NULL AND version = ${prevVer}
      `;
      if (res.count === 0) {
        const verRows = await db`
          SELECT COALESCE(version, 1) AS version
          FROM public.flipbooks
          WHERE id = ${draft.id}::uuid AND deleted_at IS NULL
          LIMIT 1
        `;
        if (!verRows[0]) throw notFound("Flipbook not found.");
        throw staleVersion(
          "This flipbook was modified elsewhere. Review latest changes before saving.",
          Number(verRows[0].version)
        );
      }
      return draft;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async updatePublishSettings(db, idOrSlug, userId, patch) {
    const clean = idOrSlug.trim();
    if (!clean) throw notFound("Flipbook not found.");
    const titleVal = patch.title !== void 0 && patch.title.trim() ? patch.title.trim() : null;
    try {
      const rows = isUUID(clean) ? await db`
            UPDATE public.flipbooks SET
              title = COALESCE(${titleVal}, title),
              subtitle = COALESCE(${patch.subtitle ?? null}, subtitle),
              description = COALESCE(${patch.description ?? null}, description),
              visibility = COALESCE(${patch.visibility ?? null}, visibility),
              publish_status = COALESCE(${patch.publishStatus ?? null}, publish_status),
              disable_download = CASE WHEN ${patch.allowDownload ?? null}::boolean IS NULL THEN disable_download ELSE NOT ${patch.allowDownload ?? null}::boolean END,
              disable_print = CASE WHEN ${patch.allowPrint ?? null}::boolean IS NULL THEN disable_print ELSE NOT ${patch.allowPrint ?? null}::boolean END,
              allowed_embed_origins = COALESCE(${patch.allowedEmbedOrigins !== void 0 ? toPgTextArray(patch.allowedEmbedOrigins) : null}::text[], allowed_embed_origins),
              version = COALESCE(version, 1) + 1,
              updated_at = now()
            WHERE deleted_at IS NULL AND user_id = ${userId} AND id = ${clean}::uuid
            RETURNING id::text AS id, COALESCE(user_id,'') AS user_id, COALESCE(workspace_id::text,'') AS workspace_id,
                      org_id::text AS org_id, collection_id::text AS collection_id, COALESCE(slug,'') AS slug,
                      COALESCE(title,'Untitled Flipbook') AS title, COALESCE(subtitle,'') AS subtitle,
                      COALESCE(description,'') AS description, storage_path, thumbnail_url,
                      manifest_url, r2_prefix, COALESCE(processing_status,'ready') AS processing_status,
                      COALESCE((SELECT jsonb_agg(jsonb_build_object('pageNumber', COALESCE((p->>'pageNumber')::int, 1))) FROM jsonb_array_elements(COALESCE(pages,'[]'::jsonb)) AS p),'[]'::jsonb) AS pages,
                      '[]'::jsonb AS page_manifest,
                      COALESCE(settings,'{}'::jsonb) AS settings, COALESCE(style_config,'{}'::jsonb) AS style_config,
                      COALESCE(lead_form_config,'{}'::jsonb) AS lead_form_config,
                      COALESCE(reader_input_config,'{}'::jsonb) AS reader_input_config,
                      COALESCE(visibility,'private') AS visibility, COALESCE(publish_status,'draft') AS publish_status,
                      COALESCE(access_mode,'public_link') AS access_mode,
                      COALESCE(allowed_embed_origins,'{}'::text[]) AS allowed_embed_origins,
                      COALESCE(password_protected,false) AS password_protected,
                      NOT COALESCE(disable_download,false) AS allow_download,
                      NOT COALESCE(disable_print,false) AS allow_print,
                      COALESCE(size_bytes,0) AS size_bytes,
                      COALESCE(views_count,views,0) AS views_count,
                      COALESCE(version,1) AS version,
                      COALESCE(created_at, now()) AS created_at,
                      COALESCE(updated_at, now()) AS updated_at
          ` : await db`
            UPDATE public.flipbooks SET
              title = COALESCE(${titleVal}, title),
              subtitle = COALESCE(${patch.subtitle ?? null}, subtitle),
              description = COALESCE(${patch.description ?? null}, description),
              visibility = COALESCE(${patch.visibility ?? null}, visibility),
              publish_status = COALESCE(${patch.publishStatus ?? null}, publish_status),
              disable_download = CASE WHEN ${patch.allowDownload ?? null}::boolean IS NULL THEN disable_download ELSE NOT ${patch.allowDownload ?? null}::boolean END,
              disable_print = CASE WHEN ${patch.allowPrint ?? null}::boolean IS NULL THEN disable_print ELSE NOT ${patch.allowPrint ?? null}::boolean END,
              allowed_embed_origins = COALESCE(${patch.allowedEmbedOrigins !== void 0 ? toPgTextArray(patch.allowedEmbedOrigins) : null}::text[], allowed_embed_origins),
              version = COALESCE(version, 1) + 1,
              updated_at = now()
            WHERE deleted_at IS NULL AND user_id = ${userId} AND slug = ${clean}
            RETURNING id::text AS id, COALESCE(user_id,'') AS user_id, COALESCE(workspace_id::text,'') AS workspace_id,
                      org_id::text AS org_id, collection_id::text AS collection_id, COALESCE(slug,'') AS slug,
                      COALESCE(title,'Untitled Flipbook') AS title, COALESCE(subtitle,'') AS subtitle,
                      COALESCE(description,'') AS description, storage_path, thumbnail_url,
                      manifest_url, r2_prefix, COALESCE(processing_status,'ready') AS processing_status,
                      COALESCE((SELECT jsonb_agg(jsonb_build_object('pageNumber', COALESCE((p->>'pageNumber')::int, 1))) FROM jsonb_array_elements(COALESCE(pages,'[]'::jsonb)) AS p),'[]'::jsonb) AS pages,
                      '[]'::jsonb AS page_manifest,
                      COALESCE(settings,'{}'::jsonb) AS settings, COALESCE(style_config,'{}'::jsonb) AS style_config,
                      COALESCE(lead_form_config,'{}'::jsonb) AS lead_form_config,
                      COALESCE(reader_input_config,'{}'::jsonb) AS reader_input_config,
                      COALESCE(visibility,'private') AS visibility, COALESCE(publish_status,'draft') AS publish_status,
                      COALESCE(access_mode,'public_link') AS access_mode,
                      COALESCE(allowed_embed_origins,'{}'::text[]) AS allowed_embed_origins,
                      COALESCE(password_protected,false) AS password_protected,
                      NOT COALESCE(disable_download,false) AS allow_download,
                      NOT COALESCE(disable_print,false) AS allow_print,
                      COALESCE(size_bytes,0) AS size_bytes,
                      COALESCE(views_count,views,0) AS views_count,
                      COALESCE(version,1) AS version,
                      COALESCE(created_at, now()) AS created_at,
                      COALESCE(updated_at, now()) AS updated_at
          `;
      const row = rows[0];
      if (!row) throw notFound("Flipbook not found.");
      const fb = mapFlipbookRow(row, false);
      const nav = getOrInitMap(fb.settings, "navigation");
      if (patch.allowDownload !== void 0) nav.allowDownload = fb.allowDownload;
      if (patch.allowPrint !== void 0) nav.allowPrint = fb.allowPrint;
      if (patch.allowAiAssistant !== void 0) fb.allowAiAssistant = patch.allowAiAssistant;
      return fb;
    } catch (err) {
      throw mapPostgresError(err, "Flipbook not found.");
    }
  }
  async softDelete(db, idOrSlug, userId) {
    const existing = await this.getByIdOrSlug(db, idOrSlug);
    if (existing.userId !== userId) {
      throw notFound("Flipbook not found.");
    }
    try {
      await db`
        UPDATE public.flipbooks
        SET deleted_at = now(), updated_at = now()
        WHERE id = ${existing.id}::uuid AND deleted_at IS NULL
      `;
      return { id: existing.id, r2Prefix: existing.r2Prefix ?? null, orgId: existing.orgId ?? null };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async bulkSoftDelete(db, ids2, userId) {
    const validIds = ids2.filter((id) => isUUID(id));
    if (validIds.length === 0) return [];
    try {
      const rows = await db`
        UPDATE public.flipbooks
        SET deleted_at = now(), updated_at = now()
        WHERE id = ANY(${toPgUuidArray(validIds)}::uuid[]) AND user_id = ${userId} AND deleted_at IS NULL
        RETURNING id::text AS id, r2_prefix, org_id::text AS org_id
      `;
      return rows.map((r) => ({ id: r.id, r2Prefix: r.r2_prefix, orgId: r.org_id }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async duplicate(tx, idOrSlug, userId) {
    const orig = await this.getByIdOrSlug(tx, idOrSlug);
    if (orig.userId !== userId) {
      throw notFound("Flipbook not found.");
    }
    await this.enforceFreeQuota(tx, userId, orig.workspaceId || "");
    const copy = {
      ...structuredClone(orig),
      id: newUUIDv4(),
      title: `${orig.title} (Copy)`,
      slug: slugify(`${orig.title} (Copy)`, "flipbook"),
      views: 0,
      viewsCount: 0,
      passwordProtected: false,
      version: 1,
      deletedAt: null,
      createdAt: "",
      updatedAt: ""
    };
    return this.create(tx, copy, "");
  }
  async listLeads(db, ebookId) {
    try {
      const rows = await db`
        SELECT id::text AS id, ebook_id::text AS ebook_id, name, email, company, payload, created_at
        FROM public.flipbook_leads
        WHERE ebook_id = ${ebookId}::uuid
        ORDER BY created_at DESC
        LIMIT 500
      `;
      return rows.map((r) => ({
        ...parseObject(r.payload),
        id: r.id,
        flipbookId: r.ebook_id,
        ...r.name ? { name: r.name } : {},
        ...r.email ? { email: r.email } : {},
        ...r.company ? { company: r.company } : {},
        createdAt: toIso6(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async resolveShareFlipbookId(db, shareToken) {
    try {
      const rows = await db`
        SELECT sl.flipbook_id::text AS flipbook_id
        FROM public.share_links sl
        JOIN public.flipbooks f ON f.id = sl.flipbook_id
        WHERE sl.token = ${shareToken} AND sl.revoked_at IS NULL AND f.deleted_at IS NULL
        LIMIT 1
      `;
      const id = rows[0]?.flipbook_id;
      if (!id) throw notFound("Share link not found.");
      return id;
    } catch (err) {
      throw mapPostgresError(err, "Share link not found.");
    }
  }
  async insertLead(db, ebookId, body) {
    const id = newUUIDv4();
    const createdAt = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      ...body,
      id,
      flipbookId: ebookId,
      createdAt
    };
    const name = typeof body.name === "string" ? body.name.trim() : typeof body.fullName === "string" ? body.fullName.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const company = typeof body.company === "string" ? body.company.trim() : "";
    try {
      await db`
        INSERT INTO public.flipbook_leads (id, ebook_id, workspace_id, name, email, company, payload, created_at)
        VALUES (
          ${id}::uuid, ${ebookId}::uuid,
          (SELECT workspace_id FROM public.flipbooks WHERE id = ${ebookId}::uuid LIMIT 1),
          NULLIF(${name}, ''), NULLIF(${email}, ''), NULLIF(${company}, ''),
          ${JSON.stringify(record)}::jsonb, ${createdAt}::timestamptz
        )
        ON CONFLICT (id) DO NOTHING
      `;
      return record;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listReaderInputs(db, ebookId) {
    try {
      const rows = await db`
        SELECT id::text AS id, ebook_id::text AS ebook_id, page_number, payload, created_at
        FROM public.flipbook_reader_inputs
        WHERE ebook_id = ${ebookId}::uuid
        ORDER BY created_at DESC
        LIMIT 200
      `;
      return rows.map((r) => ({
        ...parseObject(r.payload),
        id: r.id,
        ebookId: r.ebook_id,
        pageNumber: r.page_number,
        createdAt: toIso6(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async insertReaderInput(db, ebookId, body) {
    const id = newUUIDv4();
    const createdAt = (/* @__PURE__ */ new Date()).toISOString();
    const rawPage = Number(body.pageNumber ?? 1);
    const pageNumber = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const record = {
      ...body,
      id,
      ebookId,
      pageNumber,
      createdAt
    };
    try {
      await db`
        INSERT INTO public.flipbook_reader_inputs (id, ebook_id, workspace_id, page_number, payload, created_at)
        VALUES (
          ${id}::uuid, ${ebookId}::uuid,
          (SELECT workspace_id FROM public.flipbooks WHERE id = ${ebookId}::uuid LIMIT 1),
          ${pageNumber}, ${JSON.stringify(record)}::jsonb, ${createdAt}::timestamptz
        )
      `;
      return record;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listInteractions(db, ebookId) {
    try {
      const rows = await db`
        SELECT id::text AS id, ebook_id::text AS ebook_id, page_number, type, payload, created_at, updated_at
        FROM public.flipbook_interactions
        WHERE ebook_id = ${ebookId}::uuid
        ORDER BY page_number ASC, created_at ASC
      `;
      return rows.map((r) => ({
        ...parseObject(r.payload),
        id: r.id,
        ebookId: r.ebook_id,
        pageNumber: r.page_number,
        type: r.type,
        createdAt: toIso6(r.created_at),
        updatedAt: toIso6(r.updated_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async createInteraction(db, ebookId, body) {
    const id = newUUIDv4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const rawPage = Number(body.pageNumber ?? 1);
    const pageNumber = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const type = typeof body.type === "string" && body.type.trim() ? body.type.trim() : "hotspot";
    const record = {
      ...body,
      id,
      ebookId,
      pageNumber,
      type,
      createdAt: now,
      updatedAt: now
    };
    try {
      await db`
        INSERT INTO public.flipbook_interactions (id, ebook_id, workspace_id, page_number, type, payload, created_at, updated_at)
        VALUES (
          ${id}::uuid, ${ebookId}::uuid,
          (SELECT workspace_id FROM public.flipbooks WHERE id = ${ebookId}::uuid LIMIT 1),
          ${pageNumber}, ${type},
          ${JSON.stringify(record)}::jsonb, ${now}::timestamptz, ${now}::timestamptz
        )
      `;
      return record;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async updateInteraction(db, ebookId, interactionId, patch) {
    if (!isUUID(interactionId)) throw badRequest("Invalid interaction ID.");
    try {
      const existingRows = await db`
        SELECT id::text AS id, page_number, type, payload, created_at
        FROM public.flipbook_interactions
        WHERE id = ${interactionId}::uuid AND ebook_id = ${ebookId}::uuid
        LIMIT 1
      `;
      const existing = existingRows[0];
      if (!existing) throw notFound("Interaction not found.");
      const merged = { ...parseObject(existing.payload) };
      for (const [k, v] of Object.entries(patch)) {
        if (k === "id" || k === "ebookId" || k === "createdAt") continue;
        merged[k] = v;
      }
      const nextPage = typeof merged.pageNumber === "number" && merged.pageNumber >= 1 ? Math.floor(merged.pageNumber) : existing.page_number;
      const nextType = typeof merged.type === "string" && merged.type.trim() ? merged.type.trim() : existing.type;
      const now = (/* @__PURE__ */ new Date()).toISOString();
      merged.id = existing.id;
      merged.ebookId = ebookId;
      merged.pageNumber = nextPage;
      merged.type = nextType;
      merged.createdAt = toIso6(existing.created_at);
      merged.updatedAt = now;
      await db`
        UPDATE public.flipbook_interactions
        SET page_number = ${nextPage},
            type = ${nextType},
            payload = ${JSON.stringify(merged)}::jsonb,
            updated_at = ${now}::timestamptz
        WHERE id = ${interactionId}::uuid AND ebook_id = ${ebookId}::uuid
      `;
      return merged;
    } catch (err) {
      throw mapPostgresError(err, "Interaction not found.");
    }
  }
  async deleteInteraction(db, ebookId, interactionId) {
    if (!isUUID(interactionId)) throw badRequest("Invalid interaction ID.");
    try {
      await db`
        DELETE FROM public.flipbook_interactions
        WHERE id = ${interactionId}::uuid AND ebook_id = ${ebookId}::uuid
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getReaderState(db, userId, flipbookId) {
    if (!userId || !isUUID(flipbookId)) {
      return { currentPage: 1, bookmarks: [] };
    }
    try {
      const rows = await db`
        SELECT bookmarks, last_page
        FROM public.reader_states
        WHERE user_id = ${userId} AND flipbook_id = ${flipbookId}::uuid
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) return { currentPage: 1, bookmarks: [] };
      return {
        currentPage: Math.max(1, Number(row.last_page ?? 1)),
        bookmarks: Array.isArray(row.bookmarks) ? row.bookmarks.map(Number) : []
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async upsertReaderState(db, userId, flipbookId, currentPage, bookmarks) {
    if (!isUUID(flipbookId)) throw badRequest("Invalid flipbook ID.");
    const safePage = Math.max(1, Math.floor(currentPage));
    const safeBookmarks = bookmarks.map((b2) => Math.floor(Number(b2))).filter((b2) => Number.isFinite(b2) && b2 >= 1).slice(0, 500);
    try {
      await db`
        INSERT INTO public.reader_states (user_id, flipbook_id, bookmarks, last_page, updated_at)
        VALUES (${userId}, ${flipbookId}::uuid, ${toPgIntArray(safeBookmarks)}::int[], ${safePage}, now())
        ON CONFLICT (user_id, flipbook_id) DO UPDATE SET
          bookmarks = EXCLUDED.bookmarks,
          last_page = EXCLUDED.last_page,
          updated_at = now()
      `;
      return { currentPage: safePage, bookmarks: safeBookmarks };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw mapPostgresError(err);
    }
  }
};

// src/repository/mediaVaultRepo.ts
function toIso7(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso7, "toIso");
function mapAssetRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    organizationId: row.organization_id,
    assetKind: row.asset_kind,
    r2Key: row.r2_key,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes ?? 0),
    durationMs: row.duration_ms,
    width: row.width,
    height: row.height,
    createdAt: toIso7(row.created_at)
  };
}
__name(mapAssetRow, "mapAssetRow");
function matchesScope(asset, userId, orgId) {
  if (orgId) {
    return asset.organizationId === orgId;
  }
  return !asset.organizationId && asset.userId === userId;
}
__name(matchesScope, "matchesScope");
var MediaVaultRepo = class {
  static {
    __name(this, "MediaVaultRepo");
  }
  async create(db, input) {
    const id = input.id || newUUIDv4();
    const orgId = input.organizationId ?? "";
    try {
      const rows = await db`
        INSERT INTO public.media_assets (
          id, user_id, organization_id, workspace_id, asset_kind, r2_key, original_filename,
          mime_type, size_bytes, duration_ms, width, height
        )
        VALUES (
          ${id}::uuid,
          ${input.userId},
          NULLIF(${orgId}, '')::uuid,
          COALESCE(
            NULLIF(${orgId}, '')::uuid,
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${input.userId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${input.assetKind},
          ${input.r2Key}, ${input.originalFilename}, ${input.mimeType}, ${input.sizeBytes},
          ${input.durationMs ?? null}, ${input.width ?? null}, ${input.height ?? null}
        )
        RETURNING created_at
      `;
      return {
        ...input,
        id,
        createdAt: rows[0] ? toIso7(rows[0].created_at) : (/* @__PURE__ */ new Date()).toISOString()
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getById(db, id) {
    if (!isUUID(id)) {
      throw badRequest("Invalid media asset ID.");
    }
    try {
      const rows = await db`
        SELECT id::text AS id, user_id, organization_id::text AS organization_id,
               asset_kind, r2_key, original_filename, mime_type, size_bytes,
               duration_ms, width, height, created_at
        FROM public.media_assets
        WHERE id = ${id}::uuid
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) throw notFound("Media asset not found.");
      return mapAssetRow(row);
    } catch (err) {
      throw mapPostgresError(err, "Media asset not found.");
    }
  }
  async getByIds(db, ids2) {
    const uniqueIds = [];
    const seen = /* @__PURE__ */ new Set();
    for (const raw2 of ids2) {
      const id = raw2.trim();
      if (!isUUID(id) || seen.has(id)) continue;
      seen.add(id);
      uniqueIds.push(id);
    }
    const result = /* @__PURE__ */ new Map();
    if (uniqueIds.length === 0) return result;
    try {
      const rows = await db`
        SELECT id::text AS id, user_id, organization_id::text AS organization_id,
               asset_kind, r2_key, original_filename, mime_type, size_bytes,
               duration_ms, width, height, created_at
        FROM public.media_assets
        WHERE id = ANY(${toPgUuidArray(uniqueIds)}::uuid[])
      `;
      for (const row of rows) {
        result.set(row.id, mapAssetRow(row));
      }
      return result;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listByScope(db, userId, orgId, kind) {
    try {
      const rows = await db`
        SELECT id::text AS id, user_id, organization_id::text AS organization_id,
               asset_kind, r2_key, original_filename, mime_type, size_bytes,
               duration_ms, width, height, created_at
        FROM public.media_assets
        WHERE (
          (${orgId} <> '' AND organization_id::text = ${orgId})
          OR (${orgId} = '' AND organization_id IS NULL AND user_id = ${userId})
        )
        AND (${kind} = '' OR asset_kind = ${kind})
        ORDER BY created_at DESC
        LIMIT 100
      `;
      return rows.map(mapAssetRow);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async deleteScoped(tx, id, userId, orgId) {
    const asset = await this.getById(tx, id);
    if (!matchesScope(asset, userId, orgId)) {
      throw forbidden(
        ErrorCodes.Forbidden,
        "You do not have permission to delete this media asset."
      );
    }
    try {
      await tx`DELETE FROM public.media_assets WHERE id = ${id}::uuid`;
      await tx`
        UPDATE public.flipbooks
        SET editor_config = jsonb_set(editor_config, '{logo,assetId}', 'null'::jsonb)
        WHERE editor_config->'logo'->>'assetId' = ${id}
      `;
      await tx`
        UPDATE public.flipbooks
        SET editor_config = jsonb_set(editor_config, '{background,imageAssetId}', 'null'::jsonb)
        WHERE editor_config->'background'->>'imageAssetId' = ${id}
      `;
      await tx`
        UPDATE public.flipbooks
        SET editor_config = jsonb_set(editor_config, '{backgroundAudio,assetId}', 'null'::jsonb)
        WHERE editor_config->'backgroundAudio'->>'assetId' = ${id}
      `;
      return asset;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
};

// src/service/flipbookAssets.ts
var mediaVaultRepo = new MediaVaultRepo();
var MAX_PDF_UPLOAD_BYTES = 100 * 1024 * 1024;
var PENDING_UPLOAD_TTL_SECONDS = 1800;
async function resolveR2AssetUrl(r2, bucketName, raw2, preferPublic = false) {
  const trimmed = raw2.trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  let key = trimmed;
  if (key.startsWith("/api/assets/r2/")) {
    key = key.slice("/api/assets/r2/".length);
  }
  key = key.replace(/^\/+/, "");
  if (bucketName && key.startsWith(`${bucketName}/`)) {
    key = key.slice(bucketName.length + 1);
  }
  if (!key || trimmed.startsWith("/uploads/")) return raw2;
  if (preferPublic) {
    const pub2 = r2.publicUrl(key);
    if (pub2) return pub2;
  }
  if (r2.isPresignConfigured()) {
    try {
      const signed = await r2.presignGetObject(key, 900);
      if (signed) return signed;
    } catch {
      const pub2 = r2.publicUrl(key);
      if (pub2) return pub2;
    }
  }
  const pub = r2.publicUrl(key);
  return pub || raw2;
}
__name(resolveR2AssetUrl, "resolveR2AssetUrl");
function collectStyleMediaTasks(style) {
  if (!style || typeof style !== "object") return [];
  const tasks2 = [];
  const logo = style.logo;
  if (logo && typeof logo === "object" && !Array.isArray(logo)) {
    const m = logo;
    if (typeof m.assetId === "string" && isUUID(m.assetId)) {
      tasks2.push({ target: m, field: "imageUrl", assetId: m.assetId });
    }
  }
  const bg = style.background;
  if (bg && typeof bg === "object" && !Array.isArray(bg)) {
    const m = bg;
    if (typeof m.imageAssetId === "string" && isUUID(m.imageAssetId)) {
      tasks2.push({ target: m, field: "imageUrl", assetId: m.imageAssetId });
    }
  }
  const audio = style.backgroundAudio;
  if (audio && typeof audio === "object" && !Array.isArray(audio)) {
    const m = audio;
    if (typeof m.assetId === "string" && isUUID(m.assetId)) {
      tasks2.push({ target: m, field: "audioUrl", assetId: m.assetId });
    }
  }
  return tasks2;
}
__name(collectStyleMediaTasks, "collectStyleMediaTasks");
async function applyStyleMediaUrls(r2, tasks2, assetMap, allowPublic) {
  for (const task of tasks2) {
    const asset = assetMap.get(task.assetId);
    if (!asset) continue;
    try {
      if (allowPublic) {
        const pub = r2.publicUrl(asset.r2Key);
        if (pub) {
          task.target[task.field] = pub;
          continue;
        }
      }
      if (r2.isPresignConfigured()) {
        task.target[task.field] = await r2.presignGetObject(asset.r2Key, allowPublic ? 900 : 300);
      }
    } catch {
      continue;
    }
  }
}
__name(applyStyleMediaUrls, "applyStyleMediaUrls");
async function resolveFlipbookAssetUrls(db, r2, fb, allowPublicMedia = false, preloadedAssets) {
  const bucket = r2.bucketName;
  const resolveTop = [
    fb.thumbnailUrl ? resolveR2AssetUrl(r2, bucket, fb.thumbnailUrl, allowPublicMedia).then((u) => {
      fb.thumbnailUrl = u;
    }) : Promise.resolve(),
    fb.storagePath ? resolveR2AssetUrl(r2, bucket, fb.storagePath, allowPublicMedia).then((u) => {
      fb.storagePath = u;
    }) : Promise.resolve(),
    fb.manifestUrl ? resolveR2AssetUrl(r2, bucket, fb.manifestUrl, allowPublicMedia).then((u) => {
      fb.manifestUrl = u;
    }) : Promise.resolve()
  ];
  const pageFields = ["imageUrl", "lowResUrl", "highResUrl"];
  const patchList = /* @__PURE__ */ __name(async (items) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const ops = [];
    for (const item of items) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const obj = item;
      for (const field of pageFields) {
        const val = obj[field];
        if (typeof val === "string" && val) {
          ops.push(
            resolveR2AssetUrl(r2, bucket, val, allowPublicMedia).then((u) => {
              obj[field] = u;
            })
          );
        }
      }
    }
    if (ops.length > 0) await Promise.all(ops);
  }, "patchList");
  await Promise.all([...resolveTop, patchList(fb.pages), patchList(fb.pageManifest)]);
  const tasks2 = collectStyleMediaTasks(fb.styleConfig);
  if (tasks2.length === 0) return;
  let assetMap = preloadedAssets;
  if (!assetMap && db) {
    assetMap = await mediaVaultRepo.getByIds(
      db,
      tasks2.map((t) => t.assetId)
    );
  }
  if (assetMap && assetMap.size > 0) {
    await applyStyleMediaUrls(r2, tasks2, assetMap, allowPublicMedia);
  }
}
__name(resolveFlipbookAssetUrls, "resolveFlipbookAssetUrls");
async function resolveFlipbookListAssetUrls(db, r2, items, isPublic) {
  if (items.length === 0) return;
  const allAssetIds = [];
  for (const item of items) {
    const tasks2 = collectStyleMediaTasks(item.styleConfig);
    for (const task of tasks2) {
      allAssetIds.push(task.assetId);
    }
  }
  const assetMap = db && allAssetIds.length > 0 ? await mediaVaultRepo.getByIds(db, allAssetIds) : /* @__PURE__ */ new Map();
  for (const item of items) {
    await resolveFlipbookAssetUrls(null, r2, item, isPublic(item), assetMap);
  }
}
__name(resolveFlipbookListAssetUrls, "resolveFlipbookListAssetUrls");
async function verifyStyleAssetRefs(db, identity, orgId, style) {
  if (!style) return;
  const effectiveOrg = orgId.trim() || (isUUID(identity.orgId) ? identity.orgId : "");
  const assetIds = [];
  const collect = /* @__PURE__ */ __name((section, key) => {
    if (section && typeof section === "object" && !Array.isArray(section)) {
      const val = section[key];
      if (typeof val === "string" && val.trim()) assetIds.push(val.trim());
    }
  }, "collect");
  collect(style.logo, "assetId");
  collect(style.background, "imageAssetId");
  collect(style.backgroundAudio, "assetId");
  for (const aid of assetIds) {
    let asset;
    try {
      asset = await mediaVaultRepo.getById(db, aid);
    } catch {
      throw badRequest("Referenced media asset does not exist.");
    }
    if (effectiveOrg) {
      if (asset.organizationId !== effectiveOrg) {
        throw forbidden(
          ErrorCodes.Forbidden,
          "Media asset does not belong to this organization workspace."
        );
      }
    } else if (asset.organizationId || asset.userId !== identity.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, "Media asset does not belong to your workspace.");
    }
  }
}
__name(verifyStyleAssetRefs, "verifyStyleAssetRefs");
function validateHttpOrRelativeUrl(raw2) {
  if (raw2.startsWith("/") && !raw2.startsWith("//")) return true;
  let parsed;
  try {
    parsed = new URL(raw2);
  } catch {
    return false;
  }
  if (!parsed.host || parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }
  return !isDisallowedHost(parsed.hostname);
}
__name(validateHttpOrRelativeUrl, "validateHttpOrRelativeUrl");
function validateThumbnailUrl(raw2) {
  const lower = raw2.toLowerCase();
  if (lower.startsWith("data:")) {
    return [
      "data:image/png;base64,",
      "data:image/jpeg;base64,",
      "data:image/jpg;base64,",
      "data:image/webp;base64,",
      "data:image/gif;base64,"
    ].some((prefix) => lower.startsWith(prefix));
  }
  return validateHttpOrRelativeUrl(raw2);
}
__name(validateThumbnailUrl, "validateThumbnailUrl");
function hasPdfMagicBytes(head) {
  return head.length >= 5 && head[0] === 37 && head[1] === 80 && head[2] === 68 && head[3] === 70 && head[4] === 45;
}
__name(hasPdfMagicBytes, "hasPdfMagicBytes");
function detectUploadMime(ext, head) {
  if (head.length >= 5 && hasPdfMagicBytes(head)) {
    return ext === ".pdf" ? "application/pdf" : null;
  }
  if (ext === ".pdf") return null;
  const ascii = new TextDecoder().decode(head.subarray(0, 64)).trimStart().toLowerCase();
  if (ascii.startsWith("<!doctype") || ascii.startsWith("<html") || ascii.startsWith("<svg") || ascii.startsWith("<?xml") || ascii.startsWith("<script")) {
    return null;
  }
  if (ext === ".png" && head.length >= 8 && head[0] === 137 && head[1] === 80 && head[2] === 78 && head[3] === 71) {
    return "image/png";
  }
  if ((ext === ".jpg" || ext === ".jpeg") && head.length >= 3 && head[0] === 255 && head[1] === 216 && head[2] === 255) {
    return "image/jpeg";
  }
  if (ext === ".gif" && head.length >= 6 && head[0] === 71 && head[1] === 73 && head[2] === 70 && head[3] === 56) {
    return "image/gif";
  }
  if (ext === ".webp" && head.length >= 12 && head[0] === 82 && head[1] === 73 && head[2] === 70 && head[3] === 70 && head[8] === 87 && head[9] === 69 && head[10] === 66 && head[11] === 80) {
    return "image/webp";
  }
  if (ext === ".mp3") {
    if (head.length >= 3 && head[0] === 73 && head[1] === 68 && head[2] === 51 || head.length >= 2 && head[0] === 255 && (head[1] & 224) === 224) {
      return "audio/mpeg";
    }
    return null;
  }
  if (ext === ".wav" && head.length >= 12 && head[0] === 82 && head[1] === 73 && head[2] === 70 && head[3] === 70 && head[8] === 87 && head[9] === 65 && head[10] === 86 && head[11] === 69) {
    return "audio/wav";
  }
  if (ext === ".mp4" && head.length >= 12 && head[4] === 102 && head[5] === 116 && head[6] === 121 && head[7] === 112) {
    return "video/mp4";
  }
  return null;
}
__name(detectUploadMime, "detectUploadMime");
async function verifyAssetSignature(assetPath, fid, expStr, sig2, secret) {
  if (!fid || !expStr || !sig2 || !secret) return false;
  const exp = Number.parseInt(expStr, 10);
  if (!Number.isFinite(exp) || Math.floor(Date.now() / 1e3) > exp) return false;
  const cleanPath = assetPath.split("?")[0] ?? assetPath;
  const expected = await hmacSignBase64Url(`${fid}:${cleanPath}:${exp}`, secret);
  return constantTimeEqual(sig2, expected);
}
__name(verifyAssetSignature, "verifyAssetSignature");
function buildPurgePrefixes(bookId, r2Prefix, orgId) {
  const prefixes = /* @__PURE__ */ new Set();
  const cleanBook = bookId.trim();
  if (r2Prefix?.trim()) {
    const p = r2Prefix.trim().replace(/^\/+/, "");
    prefixes.add(p.endsWith("/") ? p : `${p}/`);
  }
  if (cleanBook) {
    prefixes.add(`flipbooks/${cleanBook}/`);
    const safeOrg = (orgId || "public").replace(/[^a-zA-Z0-9_-]/g, "_");
    const safeBook = cleanBook.replace(/[^a-zA-Z0-9_-]/g, "_");
    prefixes.add(`${safeOrg}/${safeBook}/`);
    if (safeOrg !== "public") {
      prefixes.add(`public/${safeBook}/`);
    }
  }
  return Array.from(prefixes);
}
__name(buildPurgePrefixes, "buildPurgePrefixes");
async function purgeFlipbookR2Prefixes(r2, bookId, r2Prefix, orgId) {
  if (!r2.hasBucket()) return;
  const prefixes = buildPurgePrefixes(bookId, r2Prefix, orgId);
  for (const prefix of prefixes) {
    await r2.deletePrefix(prefix).catch(() => 0);
  }
}
__name(purgeFlipbookR2Prefixes, "purgeFlipbookR2Prefixes");
function formatTitleFromFilename(filename) {
  const trimmed = filename.trim();
  const base = trimmed.split("/").pop()?.split("\\").pop() ?? trimmed;
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const cleaned = stem.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || "Untitled Flipbook";
}
__name(formatTitleFromFilename, "formatTitleFromFilename");
function escapeCsvCell(raw2) {
  const str = raw2 === null || raw2 === void 0 ? "" : typeof raw2 === "object" ? JSON.stringify(raw2) : String(raw2);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
__name(escapeCsvCell, "escapeCsvCell");
function formatLeadsCsv(leads) {
  const header = ["id", "flipbookId", "name", "email", "company", "pageNumber", "createdAt", "extra"];
  const lines = [header.join(",")];
  for (const lead of leads) {
    const known = /* @__PURE__ */ new Set(["id", "flipbookId", "name", "fullName", "email", "company", "pageNumber", "createdAt"]);
    const extra = {};
    for (const [k, v] of Object.entries(lead)) {
      if (!known.has(k)) extra[k] = v;
    }
    const row = [
      lead.id ?? "",
      lead.flipbookId ?? "",
      lead.name ?? lead.fullName ?? "",
      lead.email ?? "",
      lead.company ?? "",
      lead.pageNumber ?? "",
      lead.createdAt ?? "",
      Object.keys(extra).length > 0 ? extra : ""
    ];
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return lines.join("\r\n");
}
__name(formatLeadsCsv, "formatLeadsCsv");
async function invalidateFlipbookCaches(_kv, bookId, slug) {
  const tasks2 = [];
  if (bookId) tasks2.push(deleteEdgeCacheKey("fb_pub", bookId));
  if (slug && slug !== bookId) tasks2.push(deleteEdgeCacheKey("fb_pub", slug));
  if (tasks2.length > 0) {
    await Promise.all(tasks2.map((p) => p.catch(() => void 0)));
  }
}
__name(invalidateFlipbookCaches, "invalidateFlipbookCaches");
function parseExpectedVersion(ifMatch, bodyVersion) {
  if (ifMatch && ifMatch.trim()) {
    const cleaned = ifMatch.trim().replace(/^W\//, "").replace(/^"+|"+$/g, "").replace(/^v/, "");
    const parsed = Number.parseInt(cleaned, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (typeof bodyVersion === "number" && Number.isFinite(bodyVersion) && bodyVersion > 0) {
    return Math.floor(bodyVersion);
  }
  return 0;
}
__name(parseExpectedVersion, "parseExpectedVersion");
function isMatchingEtag(ifNoneMatch, etag) {
  if (!ifNoneMatch) return false;
  const candidates = ifNoneMatch.split(",").map((s) => s.trim().replace(/^W\//, ""));
  return candidates.includes("*") || candidates.includes(etag);
}
__name(isMatchingEtag, "isMatchingEtag");
function getExtension(filename) {
  const base = filename.split("/").pop()?.split("\\").pop() ?? filename;
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}
__name(getExtension, "getExtension");

// src/http/handlers/flipbookHandler.ts
var flipbookRepo = new FlipbookRepo();
var categoryRepo2 = new CategoryRepo();
var ALLOWED_UPLOAD_EXTENSIONS = /* @__PURE__ */ new Set([
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".mp3",
  ".mp4",
  ".wav"
]);
var bulkDeleteSchema = external_exports.object({
  ids: external_exports.array(external_exports.string()).optional(),
  ebookIds: external_exports.array(external_exports.string()).optional()
});
var publishSettingsSchema = external_exports.object({
  title: external_exports.string().optional(),
  subtitle: external_exports.string().optional(),
  description: external_exports.string().optional(),
  visibility: external_exports.string().optional(),
  publishStatus: external_exports.string().optional(),
  allowDownload: external_exports.boolean().optional(),
  allowPrint: external_exports.boolean().optional(),
  allowAiAssistant: external_exports.boolean().optional(),
  allowedEmbedOrigins: external_exports.array(external_exports.string()).optional()
});
var presignLegacySchema = external_exports.object({
  filename: external_exports.string().optional().default(""),
  contentType: external_exports.string().optional().default("application/pdf"),
  orgId: external_exports.string().optional().default(""),
  flipbookId: external_exports.string().optional().default("")
});
var ebookPresignSchema = external_exports.object({
  filename: external_exports.string().optional().default(""),
  contentType: external_exports.string().optional().default(""),
  sizeBytes: external_exports.number().finite().optional().default(0),
  orgId: external_exports.string().optional().default("")
});
var ebookCompleteSchema = external_exports.object({
  ebookId: external_exports.string().optional().default(""),
  objectKey: external_exports.string().optional().default(""),
  filename: external_exports.string().optional().default(""),
  sizeBytes: external_exports.number().finite().optional().default(0),
  orgId: external_exports.string().optional().default(""),
  collectionId: external_exports.string().nullable().optional()
});
var organizeSchema = external_exports.object({
  title: external_exports.string().optional(),
  description: external_exports.string().optional(),
  collectionId: external_exports.string().nullable().optional(),
  clearCollection: external_exports.boolean().optional().default(false),
  categoryIds: external_exports.array(external_exports.string()).optional(),
  coverKey: external_exports.string().optional(),
  status: external_exports.string().optional()
});
function isUploadedFile(entry) {
  return typeof entry === "object" && entry !== null && "arrayBuffer" in entry && "slice" in entry && "name" in entry && "size" in entry;
}
__name(isUploadedFile, "isUploadedFile");
async function isWorkspaceMemberDb(db, workspaceId, userId) {
  if (!isUUID(workspaceId) || !userId) return false;
  try {
    const rows = await db`
      SELECT 1 AS ok
      FROM public.workspace_members
      WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${userId} AND status = 'active'
      LIMIT 1
    `;
    return Boolean(rows[0]);
  } catch {
    return false;
  }
}
__name(isWorkspaceMemberDb, "isWorkspaceMemberDb");
async function canAccessAssetKeyDb(db, userId, key) {
  if (key.startsWith(`${userId}/`) || key.startsWith(`tenants/${userId}/`)) return true;
  const slash = key.indexOf("/");
  const firstSeg = slash >= 0 ? key.slice(0, slash) : key;
  const rest = slash >= 0 ? key.slice(slash + 1) : "";
  if (firstSeg === "flipbooks") {
    const nextSlash = rest.indexOf("/");
    const bookId = nextSlash >= 0 ? rest.slice(0, nextSlash) : rest;
    if (bookId) {
      try {
        const fb = await flipbookRepo.getByIdOrSlug(db, bookId);
        if (fb.userId === userId) return true;
        if (fb.orgId) return isWorkspaceMemberDb(db, fb.orgId, userId);
      } catch {
        return false;
      }
    }
    return false;
  }
  if (firstSeg) return isWorkspaceMemberDb(db, firstSeg, userId);
  return false;
}
__name(canAccessAssetKeyDb, "canAccessAssetKeyDb");
async function handleListFlipbooks(c) {
  const identity = c.get("identity");
  const userId = identity?.clerkUserId ?? "";
  const mine = c.req.query("mine") === "true";
  if (mine && !userId) {
    return writeJson(c, 200, []);
  }
  const page = Number.parseInt(c.req.query("page") ?? "0", 10) || 0;
  const limit = Number.parseInt(c.req.query("limit") ?? "0", 10) || 0;
  const status = (c.req.query("status") || c.req.query("filter") || "").trim();
  const search = (c.req.query("search") || c.req.query("q") || "").trim();
  const collectionId = (c.req.query("collectionId") || "").trim();
  const categoryId = (c.req.query("categoryId") || "").trim();
  const paginated = c.req.query("paginated") === "true";
  const isGuest = !userId;
  let cacheKey = "";
  if (isGuest) {
    cacheKey = `${status}:${search}:${collectionId}:${categoryId}:${page}:${limit}`;
    const cached = await readEdgeCacheJson("fb_list", cacheKey);
    if (cached) {
      c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
      c.header("X-Total-Count", String(cached.total));
      if (paginated) {
        return writeJson(c, 200, {
          items: cached.items,
          total: cached.total,
          page: Math.max(1, page),
          limit: limit > 0 ? limit : cached.items.length
        });
      }
      return writeJson(c, 200, cached.items);
    }
  }
  const r2 = c.get("r2");
  const sql = c.get("getSql")();
  const loadList = /* @__PURE__ */ __name(async (db) => {
    const res = await flipbookRepo.list(db, {
      userId,
      mine,
      search,
      status,
      collectionId,
      categoryId,
      page,
      limit
    });
    await resolveFlipbookListAssetUrls(
      db,
      r2,
      res.items,
      (item) => item.visibility === "public" || item.publishStatus === "published"
    );
    return res;
  }, "loadList");
  const result = isGuest ? await loadList(sql) : await withWorkspaceTx(sql, { userId }, loadList);
  if (isGuest) {
    if (cacheKey) {
      scheduleBackground(c, writeEdgeCacheJson("fb_list", cacheKey, result, 30, 60));
    }
    c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
  }
  c.header("X-Total-Count", String(result.total));
  if (paginated) {
    return writeJson(c, 200, {
      items: result.items,
      total: result.total,
      page: Math.max(1, page),
      limit: limit > 0 ? limit : result.items.length
    });
  }
  return writeJson(c, 200, result.items);
}
__name(handleListFlipbooks, "handleListFlipbooks");
async function handleGetFlipbook(c) {
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const identity = c.get("identity");
  const userId = identity?.clerkUserId ?? "";
  const r2 = c.get("r2");
  const kv = c.env.CACHE_KV;
  const passcode = c.req.header("x-flipbook-passcode") ?? "";
  const ifNoneMatch = c.req.header("if-none-match");
  if (!userId && !passcode) {
    const cached = await readEdgeCacheJson("fb_pub", idOrSlug);
    if (cached && cached.visibility === "public") {
      const etag2 = `"v${Math.max(1, cached.version)}"`;
      c.header("ETag", etag2);
      c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
      if (isMatchingEtag(ifNoneMatch, etag2)) {
        return new Response(null, { status: 304, headers: { ETag: etag2 } });
      }
      return writeJson(c, 200, cached);
    }
  }
  const sql = c.get("getSql")();
  const loadFlipbook = /* @__PURE__ */ __name(async (db) => {
    const loaded = await flipbookRepo.getByIdOrSlugWithSecret(db, idOrSlug);
    const book = loaded.flipbook;
    if (book.visibility !== "public" && book.userId !== userId) {
      throw notFound("Flipbook not found.");
    }
    if (book.userId !== userId) {
      const pub = sanitizePublicFlipbook(book);
      if (pub.passwordProtected) {
        const unlocked = loaded.passwordHash && passcode ? await verifyPasscode(passcode, loaded.passwordHash) : false;
        if (!unlocked) {
          pub.pages = [];
          pub.pageManifest = [];
          pub.storagePath = null;
          pub.manifestUrl = null;
          pub.hotspots = void 0;
          return pub;
        }
      }
      await resolveFlipbookAssetUrls(db, r2, pub, true);
      return pub;
    }
    await resolveFlipbookAssetUrls(db, r2, book, false);
    return book;
  }, "loadFlipbook");
  const fb = userId ? await withWorkspaceTx(sql, { userId }, loadFlipbook) : await loadFlipbook(sql);
  const etag = `"v${Math.max(1, fb.version)}"`;
  c.header("ETag", etag);
  if (!userId && fb.visibility === "public" && !fb.passwordProtected) {
    scheduleBackground(c, writeEdgeCacheJson("fb_pub", idOrSlug, fb, 30, 60));
    if (fb.id !== idOrSlug) {
      scheduleBackground(c, writeEdgeCacheJson("fb_pub", fb.id, fb, 30, 60));
    }
    c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
  }
  if (isMatchingEtag(ifNoneMatch, etag)) {
    return new Response(null, { status: 304, headers: { ETag: etag } });
  }
  return writeJson(c, 200, fb);
}
__name(handleGetFlipbook, "handleGetFlipbook");
async function handleCreateFlipbook(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const raw2 = await decodeJson(c.req.raw, 4 * 1024 * 1024, false);
  const title = typeof raw2.title === "string" ? raw2.title.trim() : "";
  if (!title) {
    throw validationError("Title is required.", [
      { field: "title", code: "REQUIRED", message: "required" }
    ]);
  }
  const storagePath = typeof raw2.storagePath === "string" ? raw2.storagePath.trim() : "";
  const thumbnailUrl = typeof raw2.thumbnailUrl === "string" ? raw2.thumbnailUrl.trim() : "";
  const manifestUrl = typeof raw2.manifestUrl === "string" ? raw2.manifestUrl.trim() : "";
  if (thumbnailUrl && !validateThumbnailUrl(thumbnailUrl)) {
    throw validationError("Invalid URL field.", [
      { field: "thumbnailUrl", code: "INVALID_URL", message: "invalid thumbnail URL" }
    ]);
  }
  if (manifestUrl && !validateHttpOrRelativeUrl(manifestUrl)) {
    throw validationError("Invalid URL field.", [
      { field: "manifestUrl", code: "INVALID_URL", message: "invalid manifest URL" }
    ]);
  }
  const wsId = (typeof raw2.workspaceId === "string" ? raw2.workspaceId.trim() : "") || (c.req.header("x-org-id") ?? "").trim();
  const orgId = typeof raw2.orgId === "string" && raw2.orgId.trim() ? raw2.orgId.trim() : wsId && isUUID(wsId) ? wsId : null;
  const styleConfig = raw2.styleConfig && typeof raw2.styleConfig === "object" && !Array.isArray(raw2.styleConfig) ? raw2.styleConfig : {};
  const created = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: wsId || void 0 },
    async (tx) => {
      if (storagePath && !validateHttpOrRelativeUrl(storagePath)) {
        const cleanKey = sanitizeKey(storagePath);
        if (storagePath.includes(":")) {
          throw validationError("Invalid URL field.", [
            { field: "storagePath", code: "INVALID_URL", message: "invalid storage path" }
          ]);
        }
        const ok = await canAccessAssetKeyDb(tx, identity.clerkUserId, cleanKey);
        if (!ok) {
          throw forbidden(ErrorCodes.Forbidden, "Storage key does not belong to your workspace.");
        }
      }
      await authorizeScope(tx, identity.clerkUserId, wsId, true);
      await verifyStyleAssetRefs(tx, identity, wsId, styleConfig);
      await flipbookRepo.enforceFreeQuota(tx, identity.clerkUserId, wsId);
      const bookId = newUUIDv4();
      const input = {
        id: bookId,
        userId: identity.clerkUserId,
        createdBy: identity.clerkUserId,
        workspaceId: wsId,
        orgId,
        collectionId: typeof raw2.collectionId === "string" ? raw2.collectionId : null,
        title,
        subtitle: typeof raw2.subtitle === "string" ? raw2.subtitle : "",
        slug: typeof raw2.slug === "string" ? raw2.slug.trim() : "",
        description: typeof raw2.description === "string" ? raw2.description : "",
        storagePath: storagePath || null,
        thumbnailUrl: thumbnailUrl || null,
        manifestUrl: manifestUrl || null,
        r2Prefix: typeof raw2.r2Prefix === "string" ? raw2.r2Prefix : `flipbooks/${bookId}/`,
        visibility: typeof raw2.visibility === "string" ? raw2.visibility : "private",
        publishStatus: typeof raw2.publishStatus === "string" ? raw2.publishStatus : "",
        accessMode: typeof raw2.accessMode === "string" ? raw2.accessMode : "public_link",
        allowedEmbedOrigins: Array.isArray(raw2.allowedEmbedOrigins) ? raw2.allowedEmbedOrigins.filter((v) => typeof v === "string") : [],
        status: typeof raw2.status === "string" ? raw2.status : void 0,
        pages: Array.isArray(raw2.pages) ? raw2.pages : [],
        pageManifest: Array.isArray(raw2.pageManifest) ? raw2.pageManifest : [],
        settings: raw2.settings && typeof raw2.settings === "object" && !Array.isArray(raw2.settings) ? raw2.settings : {},
        styleConfig,
        leadFormConfig: raw2.leadFormConfig && typeof raw2.leadFormConfig === "object" && !Array.isArray(raw2.leadFormConfig) ? raw2.leadFormConfig : {},
        readerInputConfig: raw2.readerInputConfig && typeof raw2.readerInputConfig === "object" && !Array.isArray(raw2.readerInputConfig) ? raw2.readerInputConfig : {},
        passwordProtected: false,
        allowDownload: Boolean(raw2.allowDownload),
        allowPrint: Boolean(raw2.allowPrint),
        allowAiAssistant: raw2.allowAiAssistant !== void 0 ? Boolean(raw2.allowAiAssistant) : true,
        sizeBytes: typeof raw2.sizeBytes === "number" ? Math.max(0, Math.floor(raw2.sizeBytes)) : 0,
        views: 0,
        viewsCount: 0,
        version: 1,
        createdAt: "",
        updatedAt: ""
      };
      return flipbookRepo.create(tx, input, "");
    }
  );
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, created.id, created.slug));
  c.header("ETag", `"v${Math.max(1, created.version)}"`);
  return writeJson(c, 201, created);
}
__name(handleCreateFlipbook, "handleCreateFlipbook");
async function handleUpdateFlipbook(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const patch = await decodeJson(c.req.raw, 16 * 1024 * 1024, false);
  const expectedVer = parseExpectedVersion(c.req.header("if-match"), patch.version);
  const orgHdr = (c.req.header("x-org-id") ?? "").trim();
  const updated = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    if (patch.styleConfig && typeof patch.styleConfig === "object" && !Array.isArray(patch.styleConfig)) {
      await verifyStyleAssetRefs(tx, identity, orgHdr, patch.styleConfig);
    }
    return flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, expectedVer, (fb) => {
      if (typeof patch.title === "string" && patch.title.trim()) fb.title = patch.title.trim();
      if (typeof patch.subtitle === "string") fb.subtitle = patch.subtitle;
      if (typeof patch.description === "string") fb.description = patch.description;
      if ("collectionId" in patch) {
        if (patch.collectionId === null || patch.collectionId === "") {
          fb.collectionId = null;
        } else if (typeof patch.collectionId === "string" && isUUID(patch.collectionId)) {
          fb.collectionId = patch.collectionId;
        }
      }
      if (typeof patch.thumbnailUrl === "string" && patch.thumbnailUrl.trim()) {
        const cleanThumb = patch.thumbnailUrl.trim();
        if (validateThumbnailUrl(cleanThumb)) fb.thumbnailUrl = cleanThumb;
      }
      if (typeof patch.visibility === "string" && patch.visibility) fb.visibility = patch.visibility;
      if (typeof patch.publishStatus === "string" && patch.publishStatus) fb.publishStatus = patch.publishStatus;
      if (typeof patch.allowDownload === "boolean") fb.allowDownload = patch.allowDownload;
      if (typeof patch.allowPrint === "boolean") fb.allowPrint = patch.allowPrint;
      if (typeof patch.allowAiAssistant === "boolean") fb.allowAiAssistant = patch.allowAiAssistant;
      if (Array.isArray(patch.pages)) fb.pages = patch.pages;
      if (Array.isArray(patch.pageManifest)) fb.pageManifest = patch.pageManifest;
      if (patch.settings && typeof patch.settings === "object" && !Array.isArray(patch.settings)) {
        fb.settings = patch.settings;
      }
      if (patch.styleConfig && typeof patch.styleConfig === "object" && !Array.isArray(patch.styleConfig)) {
        fb.styleConfig = patch.styleConfig;
      }
      if (patch.leadFormConfig && typeof patch.leadFormConfig === "object" && !Array.isArray(patch.leadFormConfig)) {
        fb.leadFormConfig = patch.leadFormConfig;
      }
      if (patch.readerInputConfig && typeof patch.readerInputConfig === "object" && !Array.isArray(patch.readerInputConfig)) {
        fb.readerInputConfig = patch.readerInputConfig;
      }
    });
  });
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  c.header("ETag", `"v${Math.max(1, updated.version)}"`);
  return writeJson(c, 200, updated);
}
__name(handleUpdateFlipbook, "handleUpdateFlipbook");
async function handleDeleteFlipbook(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const deleted = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    return flipbookRepo.softDelete(tx, idOrSlug, identity.clerkUserId);
  });
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, deleted.id, idOrSlug));
  scheduleBackground(
    c,
    purgeFlipbookR2Prefixes(c.get("r2"), deleted.id, deleted.r2Prefix, deleted.orgId)
  );
  return writeNoContent(c);
}
__name(handleDeleteFlipbook, "handleDeleteFlipbook");
async function handleBulkDeleteFlipbooks(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const raw2 = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const parsed = bulkDeleteSchema.safeParse(raw2);
  const ids2 = parsed.success ? parsed.data.ids ?? parsed.data.ebookIds ?? [] : [];
  if (ids2.length === 0) {
    throw badRequest("ids array is required.");
  }
  const deleted = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    return flipbookRepo.bulkSoftDelete(tx, ids2, identity.clerkUserId);
  });
  const r2 = c.get("r2");
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV));
  for (const ref of deleted) {
    scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, ref.id));
    scheduleBackground(c, purgeFlipbookR2Prefixes(r2, ref.id, ref.r2Prefix, ref.orgId));
  }
  return writeJson(c, 200, {
    deletedCount: deleted.length,
    deletedIds: deleted.map((d) => d.id)
  });
}
__name(handleBulkDeleteFlipbooks, "handleBulkDeleteFlipbooks");
async function handleDuplicateFlipbook(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const copy = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    return flipbookRepo.duplicate(tx, idOrSlug, identity.clerkUserId);
  });
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, copy.id, copy.slug));
  c.header("ETag", `"v${Math.max(1, copy.version)}"`);
  return writeJson(c, 201, copy);
}
__name(handleDuplicateFlipbook, "handleDuplicateFlipbook");
async function handleGetEditor(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const r2 = c.get("r2");
  const payload = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    const fb = await flipbookRepo.getByIdOrSlug(tx, idOrSlug);
    if (fb.userId !== identity.clerkUserId) throw notFound("Flipbook not found.");
    await resolveFlipbookAssetUrls(tx, r2, fb, false);
    const interactions = await flipbookRepo.listInteractions(tx, fb.id);
    return {
      flipbook: fb,
      ebook: fb,
      styleConfig: fb.styleConfig ?? {},
      pageManifest: fb.pageManifest ?? [],
      leadFormConfig: fb.leadFormConfig ?? {},
      readerInputConfig: fb.readerInputConfig ?? {},
      passwordProtected: fb.passwordProtected,
      interactions
    };
  });
  return writeJson(c, 200, payload);
}
__name(handleGetEditor, "handleGetEditor");
async function handlePatchStyle(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const style = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const r2 = c.get("r2");
  const updated = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    await verifyStyleAssetRefs(tx, identity, (c.req.header("x-org-id") ?? "").trim(), style);
    const book = await flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, 0, (fb) => {
      fb.styleConfig = style;
    });
    await resolveFlipbookAssetUrls(tx, r2, book, false);
    return book;
  });
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  return writeJson(c, 200, {
    styleConfig: updated.styleConfig ?? {},
    editorConfig: updated.styleConfig ?? {},
    flipbook: updated,
    ebook: updated
  });
}
__name(handlePatchStyle, "handlePatchStyle");
async function handlePatchEditorConfig(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const raw2 = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, true);
  const r2 = c.get("r2");
  const updated = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    const existing = await flipbookRepo.getByIdOrSlug(tx, idOrSlug);
    if (existing.userId !== identity.clerkUserId) throw notFound("Flipbook not found.");
    const normalized = validateAndNormalizeEditorConfig(
      {
        version: raw2.version ?? 2,
        titleCard: raw2.titleCard ?? {
          showFloatingTitleCard: true,
          title: "",
          subtitle: "",
          alignment: "left",
          cardBackdrop: true
        },
        pageEffect: raw2.pageEffect ?? {
          mode: "magazine",
          flipSpeedMs: 620,
          pageTurnSound: true,
          hardcoverSpine: true,
          readingDirection: "ltr",
          paperHardness: "medium",
          paperFinish: "satin"
        },
        background: raw2.background ?? {
          type: "solid",
          color: "#EDF1F5",
          blurPx: 0,
          overlayOpacity: 0
        },
        logo: raw2.logo ?? {
          enabled: false,
          position: "top-left",
          size: "md"
        },
        controls: raw2.controls ?? {
          showZoom: true,
          showThumbnails: true,
          showFullscreen: true,
          showToc: true,
          showPageNumbers: true,
          showDownload: true,
          showPrint: true,
          showShare: true,
          showAudioToggle: false,
          autoHideToolbar: false
        },
        toc: Array.isArray(raw2.toc) ? raw2.toc : [],
        backgroundAudio: raw2.backgroundAudio ?? {
          enabled: false,
          volume: 0.4,
          loop: true,
          autoplayOnInteraction: true
        }
      },
      existing.pages.length
    );
    const cfgMap = normalized;
    await verifyStyleAssetRefs(tx, identity, (c.req.header("x-org-id") ?? "").trim(), cfgMap);
    const book = await flipbookRepo.updateVersioned(tx, existing.id, identity.clerkUserId, 0, (fb) => {
      fb.styleConfig = cfgMap;
      if (normalized.titleCard.title) fb.title = normalized.titleCard.title;
      fb.subtitle = normalized.titleCard.subtitle;
    });
    await resolveFlipbookAssetUrls(tx, r2, book, false);
    return book;
  });
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  return writeJson(c, 200, {
    editorConfig: updated.styleConfig ?? {},
    styleConfig: updated.styleConfig ?? {},
    flipbook: updated,
    ebook: updated
  });
}
__name(handlePatchEditorConfig, "handlePatchEditorConfig");
async function handlePatchPublishSettings(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const raw2 = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const parsed = publishSettingsSchema.safeParse(raw2);
  if (!parsed.success) throw badRequest("Invalid publish settings payload.");
  const updated = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    return flipbookRepo.updatePublishSettings(tx, idOrSlug, identity.clerkUserId, parsed.data);
  });
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  c.header("ETag", `"v${Math.max(1, updated.version)}"`);
  return writeJson(c, 200, updated);
}
__name(handlePatchPublishSettings, "handlePatchPublishSettings");
async function handlePatchPages(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const raw2 = await decodeJson(c.req.raw, 16 * 1024 * 1024, false);
  const updated = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    return flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, 0, (fb) => {
      if (Array.isArray(raw2.pages)) fb.pages = raw2.pages;
      if (Array.isArray(raw2.pageManifest)) fb.pageManifest = raw2.pageManifest;
    });
  });
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  return writeJson(c, 200, {
    pageManifest: updated.pageManifest ?? [],
    flipbook: updated,
    ebook: updated
  });
}
__name(handlePatchPages, "handlePatchPages");
async function handlePatchPassword(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const raw2 = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const pw = (raw2.password || raw2.passcode || "").trim();
  const enabled = raw2.enabled !== void 0 ? Boolean(raw2.enabled) : Boolean(pw);
  if (enabled && pw && pw.length < 6) {
    throw validationError("Passcode must be at least 6 characters.", [
      { field: "password", code: "OUT_OF_RANGE", message: "minimum length is 6" }
    ]);
  }
  const nextHash = enabled && pw ? await hashPasscode(pw) : void 0;
  const updated = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    return flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, 0, (fb) => {
      fb.passwordProtected = enabled;
      if (!enabled) return { passwordHash: "" };
      if (nextHash) return { passwordHash: nextHash };
      return void 0;
    });
  });
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  return writeJson(c, 200, { passwordProtected: updated.passwordProtected, ebook: updated });
}
__name(handlePatchPassword, "handlePatchPassword");
async function handlePatchLeadForm(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const cfg = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const updated = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    return flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, 0, (fb) => {
      fb.leadFormConfig = cfg;
    });
  });
  return writeJson(c, 200, { leadFormConfig: updated.leadFormConfig ?? {}, ebook: updated });
}
__name(handlePatchLeadForm, "handlePatchLeadForm");
async function handlePatchReaderInput(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const cfg = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const updated = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    return flipbookRepo.updateVersioned(tx, idOrSlug, identity.clerkUserId, 0, (fb) => {
      fb.readerInputConfig = cfg;
    });
  });
  return writeJson(c, 200, { readerInputConfig: updated.readerInputConfig ?? {}, ebook: updated });
}
__name(handlePatchReaderInput, "handlePatchReaderInput");
async function handlePatchEbookOrganize(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const bookId = (c.req.param("id") ?? "").trim();
  const raw2 = await decodeJson(c.req.raw, 64 * 1024, true);
  const parsed = organizeSchema.safeParse(raw2);
  if (!parsed.success) throw badRequest("Invalid organize payload.");
  const body = parsed.data;
  const r2 = c.get("r2");
  const updated = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    const existing = await flipbookRepo.getByIdOrSlug(tx, bookId);
    const orgId = existing.orgId ?? "";
    if (orgId) {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
    } else if (existing.userId !== identity.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, "You do not own this ebook.");
    }
    if (body.title !== void 0 && !body.title.trim()) {
      throw validationError("Title cannot be empty.", [
        { field: "title", code: "REQUIRED", message: "required" }
      ]);
    }
    let resolvedCollectionId = void 0;
    if (body.clearCollection || body.collectionId === null || body.collectionId === "") {
      resolvedCollectionId = null;
    } else if (body.collectionId !== void 0) {
      const cid = body.collectionId.trim();
      if (!isUUID(cid)) throw badRequest("Invalid collectionId.");
      const colRows = await tx`
        SELECT 1 AS ok
        FROM public.collections
        WHERE id = ${cid}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${identity.clerkUserId} AND organization_id IS NULL)
        )
        LIMIT 1
      `;
      if (!colRows[0]) {
        throw forbidden(ErrorCodes.Forbidden, "Target folder does not belong to this workspace.");
      }
      resolvedCollectionId = cid;
    }
    let cleanCoverKey = "";
    if (body.coverKey && body.coverKey.trim()) {
      cleanCoverKey = sanitizeKey(body.coverKey.trim());
      const ok = await canAccessAssetKeyDb(tx, identity.clerkUserId, cleanCoverKey);
      if (!ok) {
        throw forbidden(ErrorCodes.Forbidden, "Cover key does not belong to your workspace.");
      }
    }
    let nextStatus = "";
    if (body.status !== void 0) {
      nextStatus = body.status.trim().toLowerCase();
      if (nextStatus !== "published" && nextStatus !== "draft") {
        throw validationError("Status must be draft or published.", [
          { field: "status", code: "INVALID_STATUS", message: "must be draft or published" }
        ]);
      }
    }
    const hasFieldUpdates = body.title !== void 0 || body.description !== void 0 || resolvedCollectionId !== void 0 || Boolean(cleanCoverKey) || Boolean(nextStatus);
    let book = existing;
    if (hasFieldUpdates) {
      book = await flipbookRepo.updateVersioned(tx, existing.id, existing.userId ?? identity.clerkUserId, 0, (fb) => {
        if (body.title !== void 0) fb.title = body.title.trim();
        if (body.description !== void 0) fb.description = body.description.trim();
        if (resolvedCollectionId !== void 0) fb.collectionId = resolvedCollectionId;
        if (cleanCoverKey) fb.thumbnailUrl = cleanCoverKey;
        if (nextStatus === "published") {
          fb.status = "published";
          fb.publishStatus = "published";
          fb.visibility = "public";
        } else if (nextStatus === "draft") {
          fb.status = "draft";
          fb.publishStatus = "draft";
          fb.visibility = "private";
        }
      });
    }
    if (body.categoryIds !== void 0) {
      book.categories = await categoryRepo2.setEbookCategories(
        tx,
        identity.clerkUserId,
        orgId,
        book.id,
        body.categoryIds
      );
    } else {
      await categoryRepo2.attachCategoriesToFlipbooks(tx, [book]);
    }
    await resolveFlipbookAssetUrls(tx, r2, book, false);
    return book;
  });
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  return writeJson(c, 200, updated);
}
__name(handlePatchEbookOrganize, "handlePatchEbookOrganize");
async function handleListLeads(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const format = (c.req.query("format") ?? "").trim().toLowerCase();
  const leads = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return flipbookRepo.listLeads(tx, bookId);
  });
  if (format === "csv") {
    const csv = formatLeadsCsv(leads);
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="leads.csv"',
        "X-Content-Type-Options": "nosniff"
      }
    });
  }
  return writeJson(c, 200, leads);
}
__name(handleListLeads, "handleListLeads");
async function handlePostLead(c) {
  const shareToken = (c.req.param("shareToken") ?? "").trim();
  const bookOrSlug = (c.req.param("id") ?? "").trim();
  const body = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const lead = await withWorkspaceTx(c.get("getSql")(), { userId: "" }, async (tx) => {
    let ebookId = "";
    if (shareToken) {
      ebookId = await flipbookRepo.resolveShareFlipbookId(tx, shareToken);
    } else {
      const fb = await flipbookRepo.getByIdOrSlug(tx, bookOrSlug);
      if (fb.publishStatus === "draft" || fb.visibility === "private") {
        throw notFound("Flipbook not found.");
      }
      ebookId = fb.id;
    }
    return flipbookRepo.insertLead(tx, ebookId, body);
  });
  return writeJson(c, 201, { success: true, lead });
}
__name(handlePostLead, "handlePostLead");
async function handleListReaderInputs(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const inputs = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return flipbookRepo.listReaderInputs(tx, bookId);
  });
  return writeJson(c, 200, inputs);
}
__name(handleListReaderInputs, "handleListReaderInputs");
async function handlePostReaderInput(c) {
  const shareToken = (c.req.param("shareToken") ?? "").trim();
  const bookOrSlug = (c.req.param("id") ?? "").trim();
  const body = await decodeJson(c.req.raw, 64 * 1024, false);
  const input = await withWorkspaceTx(c.get("getSql")(), { userId: "" }, async (tx) => {
    let ebookId = "";
    if (shareToken) {
      ebookId = await flipbookRepo.resolveShareFlipbookId(tx, shareToken);
    } else {
      const fb = await flipbookRepo.getByIdOrSlug(tx, bookOrSlug);
      if (fb.publishStatus === "draft" || fb.visibility === "private") {
        throw notFound("Flipbook not found.");
      }
      ebookId = fb.id;
    }
    return flipbookRepo.insertReaderInput(tx, ebookId, body);
  });
  return writeJson(c, 201, shareToken ? { success: true, input } : input);
}
__name(handlePostReaderInput, "handlePostReaderInput");
async function handleCreateInteraction(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const body = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const interaction = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return flipbookRepo.createInteraction(tx, bookId, body);
  });
  return writeJson(c, 201, interaction);
}
__name(handleCreateInteraction, "handleCreateInteraction");
async function handleUpdateInteraction(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const interactionId = (c.req.param("interactionId") ?? "").trim();
  const patch = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const interaction = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return flipbookRepo.updateInteraction(tx, bookId, interactionId, patch);
  });
  return writeJson(c, 200, interaction);
}
__name(handleUpdateInteraction, "handleUpdateInteraction");
async function handleDeleteInteraction(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const interactionId = (c.req.param("interactionId") ?? "").trim();
  await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    const bookId = await flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    await flipbookRepo.deleteInteraction(tx, bookId, interactionId);
  });
  return writeNoContent(c);
}
__name(handleDeleteInteraction, "handleDeleteInteraction");
async function handleGetReaderState(c) {
  const identity = c.get("identity");
  const bookId = (c.req.param("id") ?? "").trim();
  if (!identity?.clerkUserId || !isUUID(bookId)) {
    return writeJson(c, 200, { currentPage: 1, bookmarks: [] });
  }
  const state = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    return flipbookRepo.getReaderState(tx, identity.clerkUserId, bookId);
  });
  return writeJson(c, 200, state);
}
__name(handleGetReaderState, "handleGetReaderState");
async function handlePutReaderState(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const bookId = (c.req.param("id") ?? "").trim();
  const body = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const currentPage = typeof body.currentPage === "number" ? body.currentPage : 1;
  const bookmarks = Array.isArray(body.bookmarks) ? body.bookmarks : [];
  const saved = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    return flipbookRepo.upsertReaderState(tx, identity.clerkUserId, bookId, currentPage, bookmarks);
  });
  return writeJson(c, 200, saved);
}
__name(handlePutReaderState, "handlePutReaderState");
async function handleDirectUpload(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const r2 = c.get("r2");
  if (!r2.hasBucket()) {
    throw serviceUnavailable("Cloudflare R2 storage is not configured.");
  }
  await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
  });
  const form = await c.req.formData().catch(() => null);
  const entry = form?.get("file");
  if (!isUploadedFile(entry)) {
    throw badRequest("No file was uploaded.");
  }
  const ext = getExtension(entry.name);
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    throw validationError("Unsupported file extension.", [
      { field: "file", code: "UNSUPPORTED_EXTENSION", message: "unsupported extension" }
    ]);
  }
  if (entry.size <= 0 || entry.size > MAX_PDF_UPLOAD_BYTES) {
    throw new AppError({
      status: 413,
      code: ErrorCodes.PayloadTooLarge,
      message: "File exceeds the 100MB limit."
    });
  }
  const headBytes = new Uint8Array(await entry.slice(0, 512).arrayBuffer());
  const detectedMime = detectUploadMime(ext, headBytes);
  if (!detectedMime) {
    throw badRequest("Rejected: File content failed MIME and magic-byte verification.");
  }
  const key = buildTenantObjectKey(identity.clerkUserId, "uploads", ext);
  await r2.putObject(key, entry.stream(), detectedMime);
  const pub = r2.publicUrl(key);
  const fileUrl = pub || `/api/assets/r2/${encodeURIComponent(key)}`;
  return writeJson(c, 200, {
    success: true,
    file: {
      originalName: entry.name,
      filename: key,
      size: entry.size,
      mimetype: detectedMime,
      url: fileUrl,
      storageProvider: "cloudflare-r2"
    }
  });
}
__name(handleDirectUpload, "handleDirectUpload");
async function handleLegacyPresignUpload(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const raw2 = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, true);
  const parsed = presignLegacySchema.safeParse(raw2);
  const body = parsed.success ? parsed.data : { filename: "", contentType: "application/pdf", orgId: "", flipbookId: "" };
  let owner = identity.clerkUserId;
  const reqOrg = body.orgId.trim();
  await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    if (reqOrg && reqOrg !== identity.clerkUserId) {
      const ok = await isWorkspaceMemberDb(tx, reqOrg, identity.clerkUserId);
      if (!ok) {
        throw forbidden(ErrorCodes.Forbidden, "You are not a member of the requested organization.");
      }
      owner = reqOrg;
    }
  });
  const bookId = body.flipbookId.trim() || `fb-${randomHex(4)}`;
  const ext = getExtension(body.filename) || ".pdf";
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    throw validationError("Unsupported file extension.", [
      { field: "filename", code: "UNSUPPORTED_EXTENSION", message: "unsupported extension" }
    ]);
  }
  const key = buildTenantObjectKey(owner, `flipbooks-${bookId}`, ext);
  const r2 = c.get("r2");
  let presigned = null;
  if (r2.isPresignConfigured()) {
    const uploadUrl = await r2.presignPutObject(key, body.contentType || "application/pdf", 0, 900);
    presigned = { uploadUrl, key, expiresIn: 900 };
  }
  return writeJson(c, 200, {
    flipbookId: bookId,
    r2Key: key,
    presigned,
    fallbackUploadEndpoint: "/api/upload"
  });
}
__name(handleLegacyPresignUpload, "handleLegacyPresignUpload");
async function handleEbookPresign(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const raw2 = await decodeJson(c.req.raw, 32 * 1024, true);
  const parsed = ebookPresignSchema.safeParse(raw2);
  const body = parsed.success ? parsed.data : { filename: "", contentType: "", sizeBytes: 0, orgId: "" };
  const orgId = body.orgId.trim() && body.orgId.trim() !== identity.clerkUserId ? body.orgId.trim() : "";
  await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      await flipbookRepo.enforceFreeQuota(tx, identity.clerkUserId, orgId);
    }
  );
  if (!body.filename.trim() || getExtension(body.filename) !== ".pdf") {
    throw validationError("Only .pdf files are supported.", [
      { field: "filename", code: "INVALID_FILENAME", message: "must end with .pdf" }
    ]);
  }
  if (body.contentType.trim() !== "application/pdf") {
    throw validationError("Content-Type must be application/pdf.", [
      { field: "contentType", code: "INVALID_CONTENT_TYPE", message: "must be application/pdf" }
    ]);
  }
  if (body.sizeBytes <= 0 || body.sizeBytes > MAX_PDF_UPLOAD_BYTES) {
    throw validationError("PDF size must be between 1 byte and 100 MB.", [
      { field: "sizeBytes", code: "INVALID_SIZE", message: "1 byte to 100 MB allowed" }
    ]);
  }
  const ebookId = newUUIDv4();
  const objectKey = `flipbooks/${ebookId}/source/${newUUIDv4()}.pdf`;
  await writeKvJson(
    c.env.CACHE_KV,
    `pending_upload:${objectKey}`,
    { userId: identity.clerkUserId, orgId, ebookId },
    PENDING_UPLOAD_TTL_SECONDS
  );
  const r2 = c.get("r2");
  let uploadUrl = "";
  if (r2.isPresignConfigured()) {
    try {
      uploadUrl = await r2.presignPutObject(objectKey, "application/pdf", body.sizeBytes, 900);
    } catch (err) {
      throw serviceUnavailable("Failed to mint R2 upload URL.", err);
    }
  }
  return writeJson(c, 200, {
    uploadUrl,
    objectKey,
    ebookId,
    fallbackUploadEndpoint: "/api/upload"
  });
}
__name(handleEbookPresign, "handleEbookPresign");
async function handleEbookUploadComplete(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const raw2 = await decodeJson(c.req.raw, 32 * 1024, true);
  const parsed = ebookCompleteSchema.safeParse(raw2);
  const body = parsed.success ? parsed.data : { ebookId: "", objectKey: "", filename: "", sizeBytes: 0, orgId: "", collectionId: null };
  const orgId = body.orgId.trim() && body.orgId.trim() !== identity.clerkUserId ? body.orgId.trim() : "";
  const objectKey = sanitizeKey(body.objectKey);
  const kv = c.env.CACHE_KV;
  const pendingKey = `pending_upload:${objectKey}`;
  const pending = await readKvJson(kv, pendingKey);
  if (pending) {
    scheduleBackground(c, deleteKvKey(kv, pendingKey));
    if (pending.userId !== identity.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, "Upload objectKey does not belong to the caller.");
    }
  }
  const r2 = c.get("r2");
  let verifiedSize = Math.max(0, Math.floor(body.sizeBytes));
  if (r2.hasBucket()) {
    const head = await r2.headObject(objectKey);
    if (!head) {
      throw badRequest("Uploaded PDF was not found in Cloudflare R2.");
    }
    if (head.size <= 0 || head.size > MAX_PDF_UPLOAD_BYTES) {
      throw validationError("Uploaded PDF exceeds the 100 MB limit.", [
        { field: "sizeBytes", code: "INVALID_SIZE", message: "must be <= 100 MB" }
      ]);
    }
    verifiedSize = head.size;
    const rangeObj = await r2.getObjectRange(objectKey, "bytes=0-15");
    if (rangeObj) {
      const magic = new Uint8Array(await rangeObj.arrayBuffer());
      if (!hasPdfMagicBytes(magic)) {
        throw badRequest("Rejected: Uploaded file does not start with valid PDF magic bytes (%PDF-).");
      }
    }
  }
  const ebookId = isUUID(body.ebookId.trim()) ? body.ebookId.trim() : newUUIDv4();
  const created = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      await flipbookRepo.enforceFreeQuota(tx, identity.clerkUserId, orgId);
      if (!pending) {
        const validTenant = objectKey.startsWith(`tenants/${identity.clerkUserId}/`) || orgId && objectKey.startsWith(`tenants/${orgId}/`);
        const validBook = isUUID(ebookId) && objectKey.startsWith(`flipbooks/${ebookId}/source/`);
        if (!validTenant && !validBook) {
          throw forbidden(ErrorCodes.Forbidden, "Upload objectKey does not belong to your workspace.");
        }
        if (validBook) {
          try {
            const existing = await flipbookRepo.getByIdOrSlug(tx, ebookId);
            if (existing.userId !== identity.clerkUserId) {
              throw forbidden(ErrorCodes.Forbidden, "Flipbook does not belong to the caller.");
            }
          } catch (err) {
            if (err instanceof AppError && err.status === 403) throw err;
          }
        }
      }
      const book = {
        id: ebookId,
        userId: identity.clerkUserId,
        createdBy: identity.clerkUserId,
        workspaceId: orgId,
        orgId: orgId || null,
        collectionId: body.collectionId ?? null,
        slug: "",
        title: formatTitleFromFilename(body.filename),
        description: "",
        storagePath: objectKey,
        r2Prefix: `flipbooks/${ebookId}/`,
        processingStatus: "processing",
        visibility: "private",
        publishStatus: "draft",
        status: "draft",
        sizeBytes: verifiedSize,
        pages: [],
        settings: {},
        passwordProtected: false,
        allowDownload: true,
        allowPrint: true,
        allowAiAssistant: true,
        views: 0,
        viewsCount: 0,
        version: 1,
        createdAt: "",
        updatedAt: ""
      };
      const saved = await flipbookRepo.create(tx, book, "");
      await resolveFlipbookAssetUrls(tx, r2, saved, false);
      return saved;
    }
  );
  scheduleBackground(c, invalidateFlipbookCaches(kv, created.id, created.slug));
  return writeJson(c, 202, { ebook: created, jobId: newUUIDv4() });
}
__name(handleEbookUploadComplete, "handleEbookUploadComplete");
async function handleGetR2Asset(c) {
  const fullPath = new URL(c.req.url).pathname;
  const prefix = "/api/assets/r2/";
  const encodedKey = fullPath.startsWith(prefix) ? fullPath.slice(prefix.length) : "";
  let rawKey2 = "";
  try {
    rawKey2 = decodeURIComponent(encodedKey);
  } catch {
    throw badRequest("Invalid asset key.");
  }
  const key = sanitizeKey(rawKey2);
  const cfg = c.get("config");
  const secret = cfg.assetSigningSecret || cfg.shareCookieSecret;
  const sigOk = await verifyAssetSignature(
    `/api/assets/r2/${encodedKey}`,
    c.req.query("fid") ?? "",
    c.req.query("exp") ?? "",
    c.req.query("sig") ?? "",
    secret
  );
  const identity = c.get("identity");
  if (!sigOk) {
    if (!identity?.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, "Valid signed asset token or owner access required.");
    }
    const allowed = await withWorkspaceTx(
      c.get("getSql")(),
      { userId: identity.clerkUserId },
      (tx) => canAccessAssetKeyDb(tx, identity.clerkUserId, key)
    );
    if (!allowed) {
      throw forbidden(ErrorCodes.Forbidden, "Valid signed asset token or owner access required.");
    }
  }
  const r2 = c.get("r2");
  if (!r2.hasBucket()) {
    throw serviceUnavailable("Cloudflare R2 storage is not configured.");
  }
  const rangeHdr = c.req.header("range") ?? "";
  if (rangeHdr) {
    const obj2 = await r2.getObjectRange(key, rangeHdr);
    if (!obj2) throw notFound("Asset not found.");
    const headers = new Headers();
    headers.set("Content-Type", obj2.httpMetadata?.contentType || "application/octet-stream");
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", "private, max-age=300");
    const r = obj2.range;
    if (r && obj2.size > 0) {
      const start = r.offset ?? Math.max(0, obj2.size - (r.suffix ?? 0));
      const len = r.length ?? Math.max(0, obj2.size - start);
      const end = Math.max(start, start + len - 1);
      headers.set("Content-Range", `bytes ${start}-${end}/${obj2.size}`);
      headers.set("Content-Length", String(len));
      return new Response(obj2.body, { status: 206, headers });
    }
    headers.set("Content-Length", String(obj2.size));
    return new Response(obj2.body, { status: 200, headers });
  }
  if (r2.isPresignConfigured()) {
    const signedUrl = await r2.presignGetObject(key, 300);
    return new Response(null, {
      status: 302,
      headers: {
        Location: signedUrl,
        "Cache-Control": "private, max-age=300",
        "Accept-Ranges": "bytes"
      }
    });
  }
  const obj = await r2.getObject(key);
  if (!obj) throw notFound("Asset not found.");
  return new Response(obj.body, {
    status: 200,
    headers: {
      "Content-Type": obj.httpMetadata?.contentType || "application/octet-stream",
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=300",
      "Content-Length": String(obj.size)
    }
  });
}
__name(handleGetR2Asset, "handleGetR2Asset");
async function handleSyncEbookR2(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const r2 = c.get("r2");
  if (!r2.hasBucket()) {
    throw serviceUnavailable("Cloudflare R2 storage is not configured.");
  }
  const synced = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    const fb = await flipbookRepo.getByIdOrSlug(tx, idOrSlug);
    if (fb.userId !== identity.clerkUserId) throw notFound("Flipbook not found.");
    const prefix = `flipbooks/${fb.id}/`;
    const manifestKey = `${prefix}manifest.json`;
    const manifestBody = JSON.stringify({
      flipbookId: fb.id,
      title: fb.title,
      pageCount: fb.pages.length,
      pages: fb.pageManifest && fb.pageManifest.length > 0 ? fb.pageManifest : fb.pages,
      syncedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    await r2.putObject(manifestKey, manifestBody, "application/json");
    const manifestUrl = r2.publicUrl(manifestKey) || `/api/assets/r2/${encodeURIComponent(manifestKey)}`;
    const updated = await flipbookRepo.updateVersioned(tx, fb.id, identity.clerkUserId, 0, (book) => {
      book.r2Prefix = prefix;
      book.manifestUrl = manifestUrl;
      book.processingStatus = "ready";
    });
    await resolveFlipbookAssetUrls(tx, r2, updated, false);
    return updated;
  });
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, synced.id, synced.slug));
  return writeJson(c, 200, {
    message: "Flipbook manifest synced to Cloudflare R2.",
    flipbook: synced
  });
}
__name(handleSyncEbookR2, "handleSyncEbookR2");
async function handleReplacePdf(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const r2 = c.get("r2");
  const form = await c.req.formData().catch(() => null);
  if (!form) throw badRequest("Multipart form data is required.");
  const fileEntry = form.get("file");
  const pagesRaw = typeof form.get("pages") === "string" ? String(form.get("pages")) : "[]";
  const thumbnailRaw = typeof form.get("thumbnailUrl") === "string" ? String(form.get("thumbnailUrl")).trim() : "";
  const sizeField = Number.parseInt(String(form.get("sizeBytes") ?? "0"), 10) || 0;
  let pages = [];
  try {
    const parsed = JSON.parse(pagesRaw);
    if (!Array.isArray(parsed)) throw new Error("pages must be an array");
    pages = parsed;
  } catch {
    throw badRequest("pages must be valid JSON array.");
  }
  if (thumbnailRaw && !validateThumbnailUrl(thumbnailRaw)) {
    throw validationError("Invalid thumbnailUrl.", [
      { field: "thumbnailUrl", code: "INVALID_URL", message: "invalid URL" }
    ]);
  }
  let newObjectKey = "";
  let newSize = Math.max(0, sizeField);
  let oldRef = null;
  const updated = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    const existing = await flipbookRepo.getByIdOrSlug(tx, idOrSlug);
    if (existing.userId !== identity.clerkUserId) throw notFound("Flipbook not found.");
    oldRef = { id: existing.id, r2Prefix: existing.r2Prefix ?? null, orgId: existing.orgId ?? null };
    if (isUploadedFile(fileEntry)) {
      if (!r2.hasBucket()) throw serviceUnavailable("Cloudflare R2 storage is not configured.");
      if (getExtension(fileEntry.name) !== ".pdf") {
        throw validationError("Only .pdf files are supported.", [
          { field: "file", code: "INVALID_FILENAME", message: "must end with .pdf" }
        ]);
      }
      if (fileEntry.size <= 0 || fileEntry.size > MAX_PDF_UPLOAD_BYTES) {
        throw new AppError({
          status: 413,
          code: ErrorCodes.PayloadTooLarge,
          message: "PDF exceeds the 100 MB limit."
        });
      }
      const head = new Uint8Array(await fileEntry.slice(0, 16).arrayBuffer());
      if (!hasPdfMagicBytes(head)) {
        throw badRequest("Rejected: File does not start with valid PDF magic bytes (%PDF-).");
      }
      newObjectKey = `flipbooks/${existing.id}/source/${newUUIDv4()}.pdf`;
      await r2.putObject(newObjectKey, fileEntry.stream(), "application/pdf");
      newSize = fileEntry.size;
    }
    const saved = await flipbookRepo.updateVersioned(tx, existing.id, identity.clerkUserId, 0, (fb) => {
      fb.pages = pages;
      fb.pageManifest = [];
      if (newObjectKey) {
        fb.storagePath = newObjectKey;
        fb.r2Prefix = `flipbooks/${existing.id}/`;
        fb.sizeBytes = newSize;
      } else if (sizeField > 0) {
        fb.sizeBytes = sizeField;
      }
      if (thumbnailRaw) fb.thumbnailUrl = thumbnailRaw;
      fb.processingStatus = "ready";
    });
    await resolveFlipbookAssetUrls(tx, r2, saved, false);
    return saved;
  });
  scheduleBackground(c, invalidateFlipbookCaches(c.env.CACHE_KV, updated.id, updated.slug));
  if (newObjectKey && oldRef) {
    const ref = oldRef;
    const safeOrg = (ref.orgId || "public").replace(/[^a-zA-Z0-9_-]/g, "_");
    const safeBook = ref.id.replace(/[^a-zA-Z0-9_-]/g, "_");
    const legacyPrefix = `${safeOrg}/${safeBook}/`;
    if (legacyPrefix !== `flipbooks/${ref.id}/`) {
      scheduleBackground(c, r2.deletePrefix(legacyPrefix).catch(() => 0));
    }
  }
  return writeJson(c, 200, updated);
}
__name(handleReplacePdf, "handleReplacePdf");
async function handleUploadEditorAsset(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const r2 = c.get("r2");
  if (!r2.hasBucket()) throw serviceUnavailable("Cloudflare R2 storage is not configured.");
  const form = await c.req.formData().catch(() => null);
  if (!form) throw badRequest("Multipart form data is required.");
  const rawKind = typeof form.get("kind") === "string" ? String(form.get("kind")).trim().toLowerCase() : "interaction";
  const fileEntry = form.get("file");
  if (!isUploadedFile(fileEntry)) throw badRequest("file is required.");
  const mappedKind = rawKind === "logo" ? "logo" : rawKind === "background" ? "background_image" : rawKind === "audio" ? "background_audio" : "";
  let verifiedMime = "";
  let ext = getExtension(fileEntry.name);
  const head = new Uint8Array(await fileEntry.slice(0, 512).arrayBuffer());
  if (mappedKind) {
    const spec = validateVaultSpec(mappedKind, fileEntry.type || "application/octet-stream", fileEntry.size);
    const magic = verifyMagicBytes(spec.kind, head);
    if (!magic.valid) {
      throw badRequest("File contents failed magic-byte security verification.");
    }
    verifiedMime = magic.detectedMime;
    ext = spec.ext;
  } else {
    if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
      throw validationError("Unsupported file extension.", [
        { field: "file", code: "UNSUPPORTED_EXTENSION", message: "unsupported extension" }
      ]);
    }
    if (fileEntry.size <= 0 || fileEntry.size > MAX_PDF_UPLOAD_BYTES) {
      throw new AppError({
        status: 413,
        code: ErrorCodes.PayloadTooLarge,
        message: "File exceeds size limit."
      });
    }
    const detected = detectUploadMime(ext, head);
    if (!detected) {
      throw badRequest("File contents failed MIME and magic-byte verification.");
    }
    verifiedMime = detected;
  }
  const bookId = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    await authorizeScope(tx, identity.clerkUserId, "", true);
    return flipbookRepo.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
  });
  const safeExt = ext.startsWith(".") ? ext : `.${ext}`;
  const key = `flipbooks/${bookId}/assets/${rawKind}/${newUUIDv4()}${safeExt}`;
  await r2.putObject(key, fileEntry.stream(), verifiedMime);
  const pub = r2.publicUrl(key);
  const url = pub || (r2.isPresignConfigured() ? await r2.presignGetObject(key, 900) : `/api/assets/r2/${encodeURIComponent(key)}`);
  return writeJson(c, 201, {
    url,
    path: key,
    size: fileEntry.size,
    contentType: verifiedMime
  });
}
__name(handleUploadEditorAsset, "handleUploadEditorAsset");

// src/repository/privacyExportRepo.ts
function toIso8(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso8, "toIso");
function mapExportRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    workspaceId: row.workspace_id,
    status: row.status,
    objectKey: row.object_key,
    fileBytes: Number(row.file_bytes ?? 0),
    checksumSha256: row.checksum_sha256,
    errorMessage: row.error_message,
    expiresAt: row.expires_at ? toIso8(row.expires_at) : null,
    createdAt: toIso8(row.created_at),
    updatedAt: toIso8(row.updated_at),
    completedAt: row.completed_at ? toIso8(row.completed_at) : null
  };
}
__name(mapExportRow, "mapExportRow");
var PrivacyExportRepo = class {
  static {
    __name(this, "PrivacyExportRepo");
  }
  async create(db, userId, workspaceId = null) {
    const id = newUUIDv4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    try {
      await db`
        INSERT INTO public.privacy_exports (id, user_id, workspace_id, status, created_at, updated_at)
        VALUES (${id}::uuid, ${userId}, ${workspaceId}, 'pending', ${now}::timestamptz, ${now}::timestamptz)
      `;
      return {
        id,
        userId,
        workspaceId,
        status: "pending",
        fileBytes: 0,
        createdAt: now,
        updatedAt: now
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async markCompleted(db, id, userId, objectKey, fileBytes, checksumSha256, expiresAtIso) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    try {
      await db`
        UPDATE public.privacy_exports
        SET status = 'completed',
            object_key = NULLIF(${objectKey}, ''),
            file_bytes = ${Math.max(0, Math.floor(fileBytes))},
            checksum_sha256 = NULLIF(${checksumSha256}, ''),
            expires_at = ${expiresAtIso}::timestamptz,
            completed_at = ${now}::timestamptz,
            updated_at = ${now}::timestamptz
        WHERE id = ${id}::uuid AND user_id = ${userId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async markFailed(db, id, userId, errorMessage) {
    try {
      await db`
        UPDATE public.privacy_exports
        SET status = 'failed', error_message = ${errorMessage}, updated_at = now()
        WHERE id = ${id}::uuid AND user_id = ${userId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getOwnedMeta(db, id, userId) {
    if (!isUUID(id)) throw notFound("Privacy export not found.");
    try {
      const rows = await db`
        SELECT id::text AS id, user_id, workspace_id::text AS workspace_id, status,
               object_key, file_bytes, checksum_sha256, error_message,
               expires_at, created_at, updated_at, completed_at
        FROM public.privacy_exports
        WHERE id = ${id}::uuid AND user_id = ${userId}
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) throw notFound("Privacy export not found.");
      return mapExportRow(row);
    } catch (err) {
      throw mapPostgresError(err, "Privacy export not found.");
    }
  }
  async listByUser(db, userId, limit = 10) {
    const safeLimit = limit > 0 && limit <= 25 ? limit : 10;
    try {
      const rows = await db`
        SELECT id::text AS id, user_id, workspace_id::text AS workspace_id, status,
               object_key, file_bytes, checksum_sha256, error_message,
               expires_at, created_at, updated_at, completed_at
        FROM public.privacy_exports
        WHERE user_id = ${userId}
        ORDER BY created_at DESC
        LIMIT ${safeLimit}
      `;
      return rows.map(mapExportRow);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listExpired(db, nowIso, limit = 50) {
    const safeLimit = limit > 0 ? Math.min(limit, 200) : 50;
    try {
      const rows = await db`
        SELECT id::text AS id, object_key
        FROM public.privacy_exports
        WHERE expires_at IS NOT NULL AND expires_at < ${nowIso}::timestamptz AND status <> 'expired'
        LIMIT ${safeLimit}
      `;
      return rows.map((r) => ({ id: r.id, objectKey: r.object_key }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async markExpiredByIds(db, ids2) {
    const valid = ids2.filter((id) => isUUID(id));
    if (valid.length === 0) return 0;
    try {
      const res = await db`
        UPDATE public.privacy_exports
        SET status = 'expired', payload_json = NULL, updated_at = now()
        WHERE id = ANY(${toPgUuidArray(valid)}::uuid[])
      `;
      return res.count ?? valid.length;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async purgeExpired(db, nowIso) {
    try {
      const rows = await db`
        UPDATE public.privacy_exports
        SET status = 'expired', payload_json = NULL, updated_at = now()
        WHERE expires_at IS NOT NULL AND expires_at < ${nowIso}::timestamptz AND status <> 'expired'
        RETURNING id::text AS id, object_key
      `;
      return rows.map((r) => ({ id: r.id, objectKey: r.object_key }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
};

// src/cron/cascadePurge.ts
var RETENTION_MS = 30 * 24 * 60 * 60 * 1e3;
var BATCH_LIMIT = 50;
var CONCURRENCY = 4;
async function runCascadePurge(sql, r2, nowMs = Date.now(), limit = BATCH_LIMIT) {
  const cutoffIso = new Date(nowMs - RETENTION_MS).toISOString();
  const nowIso = new Date(nowMs).toISOString();
  const exportRepo = new PrivacyExportRepo();
  let purgedFlipbooks = 0;
  let purgedExports = 0;
  let deletedR2Prefixes = 0;
  let deletedR2Keys = 0;
  try {
    const rows = await sql`
      SELECT id::text AS id, org_id::text AS org_id, storage_path, r2_prefix
      FROM public.flipbooks
      WHERE deleted_at IS NOT NULL AND deleted_at < ${cutoffIso}::timestamptz
      ORDER BY deleted_at ASC
      LIMIT ${limit}
    `;
    const purgedIds = [];
    if (rows.length > 0) {
      if (!r2.hasBucket()) {
        logStructured("warn", "cascade_purge_skipped_no_r2", { pending_flipbooks: rows.length });
      } else {
        let cursor = 0;
        async function worker() {
          while (cursor < rows.length) {
            const idx = cursor++;
            const row = rows[idx];
            if (!row) continue;
            try {
              if (row.storage_path && !row.storage_path.includes("://")) {
                await r2.deleteObjects([row.storage_path]);
                deletedR2Keys += 1;
              }
              const prefixes = buildPurgePrefixes(row.id, row.r2_prefix, row.org_id);
              for (const prefix of prefixes) {
                const count = await r2.deletePrefix(prefix);
                if (count > 0) deletedR2Prefixes += 1;
                deletedR2Keys += count;
              }
              purgedIds.push(row.id);
            } catch (err) {
              logStructured("warn", "cascade_purge_r2_failed", {
                flipbook_id: row.id,
                error: err instanceof Error ? err.message : "unknown"
              });
            }
          }
        }
        __name(worker, "worker");
        const workers = Array.from({ length: Math.min(CONCURRENCY, rows.length) }, () => worker());
        await Promise.all(workers);
        if (purgedIds.length > 0) {
          await sql`
            DELETE FROM public.flipbooks
            WHERE id = ANY(${toPgUuidArray(purgedIds)}::uuid[])
          `;
          purgedFlipbooks = purgedIds.length;
        }
      }
    }
  } catch (err) {
    logStructured("warn", "cascade_purge_flipbooks_failed", {
      error: err instanceof Error ? err.message : "unknown"
    });
  }
  try {
    const expired = await exportRepo.listExpired(sql, nowIso, limit);
    if (expired.length > 0) {
      const readyIds = [];
      for (const item of expired) {
        if (!item.objectKey || !item.objectKey.trim()) {
          readyIds.push(item.id);
          continue;
        }
        if (!r2.hasBucket()) continue;
        try {
          await r2.deleteObjects([item.objectKey]);
          deletedR2Keys += 1;
          readyIds.push(item.id);
        } catch (err) {
          logStructured("warn", "cascade_purge_export_r2_failed", {
            export_id: item.id,
            error: err instanceof Error ? err.message : "unknown"
          });
        }
      }
      if (readyIds.length > 0) {
        purgedExports = await exportRepo.markExpiredByIds(sql, readyIds);
      }
    }
  } catch (err) {
    logStructured("warn", "cascade_purge_exports_failed", {
      error: err instanceof Error ? err.message : "unknown"
    });
  }
  logStructured("info", "cascade_purge_complete", {
    purged_flipbooks: purgedFlipbooks,
    purged_exports: purgedExports,
    deleted_r2_prefixes: deletedR2Prefixes,
    deleted_r2_keys: deletedR2Keys
  });
  return { purgedFlipbooks, purgedExports, deletedR2Prefixes, deletedR2Keys };
}
__name(runCascadePurge, "runCascadePurge");

// src/domain/media.ts
var MediaStatuses = {
  Pending: "pending",
  Active: "active",
  Deleted: "deleted"
};

// src/repository/mediaRepo.ts
function toIso9(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso9, "toIso");
function mapRow(row) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    uploadedBy: row.uploaded_by,
    objectKey: row.object_key,
    contentType: row.content_type,
    sizeBytes: Number(row.size_bytes ?? 0),
    status: row.status,
    createdAt: toIso9(row.created_at),
    updatedAt: toIso9(row.updated_at)
  };
}
__name(mapRow, "mapRow");
var MediaRepo = class {
  static {
    __name(this, "MediaRepo");
  }
  async createPending(db, input) {
    const id = input.id || newUUIDv4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    try {
      await db`
        INSERT INTO public.media_objects (
          id, workspace_id, uploaded_by, object_key, content_type, size_bytes, status, created_at, updated_at
        )
        VALUES (
          ${id}::uuid, ${input.workspaceId}::uuid, ${input.uploadedBy}, ${input.objectKey},
          ${input.contentType}, ${input.sizeBytes}, ${MediaStatuses.Pending}, ${now}::timestamptz, ${now}::timestamptz
        )
      `;
      return {
        id,
        workspaceId: input.workspaceId,
        uploadedBy: input.uploadedBy,
        objectKey: input.objectKey,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        status: MediaStatuses.Pending,
        createdAt: now,
        updatedAt: now
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getById(db, workspaceId, mediaId) {
    if (!isUUID(mediaId) || !isUUID(workspaceId)) {
      throw badRequest("Invalid identifier format.");
    }
    try {
      const rows = await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, uploaded_by, object_key,
               content_type, size_bytes, status, created_at, updated_at
        FROM public.media_objects
        WHERE id = ${mediaId}::uuid AND workspace_id = ${workspaceId}::uuid AND status <> 'deleted'
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) throw notFound("Media object not found.");
      return mapRow(row);
    } catch (err) {
      throw mapPostgresError(err, "Media object not found.");
    }
  }
  async markActive(db, mediaId, verifiedSize) {
    if (!isUUID(mediaId)) throw badRequest("Invalid media ID.");
    try {
      await db`
        UPDATE public.media_objects
        SET status = 'active',
            size_bytes = CASE WHEN ${verifiedSize} > 0 THEN ${verifiedSize} ELSE size_bytes END,
            updated_at = now()
        WHERE id = ${mediaId}::uuid
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async markDeleted(db, workspaceId, mediaId) {
    if (!isUUID(mediaId) || !isUUID(workspaceId)) {
      throw badRequest("Invalid identifier format.");
    }
    try {
      await db`
        UPDATE public.media_objects
        SET status = 'deleted', updated_at = now()
        WHERE id = ${mediaId}::uuid AND workspace_id = ${workspaceId}::uuid
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async markDeletedBatch(db, ids2) {
    const valid = ids2.filter((id) => isUUID(id));
    if (valid.length === 0) return 0;
    try {
      const res = await db`
        UPDATE public.media_objects
        SET status = 'deleted', updated_at = now()
        WHERE id = ANY(${toPgUuidArray(valid)}::uuid[])
      `;
      return res.count ?? valid.length;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listStalePendingOrDeleted(db, olderThanIso, limit = 50) {
    const safeLimit = limit > 0 ? Math.min(limit, 200) : 50;
    try {
      const rows = await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id, uploaded_by, object_key,
               content_type, size_bytes, status, created_at, updated_at
        FROM public.media_objects
        WHERE status IN ('pending', 'deleted') AND updated_at < ${olderThanIso}::timestamptz
        ORDER BY updated_at ASC
        LIMIT ${safeLimit}
      `;
      return rows.map(mapRow);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
};

// src/cron/r2OrphanCleanup.ts
var MAX_AGE_MS = 24 * 60 * 60 * 1e3;
var BATCH_LIMIT2 = 50;
var CONCURRENCY2 = 4;
async function runR2OrphanCleanup(sql, r2, nowMs = Date.now(), limit = BATCH_LIMIT2) {
  if (!r2.hasBucket()) {
    return { scanned: 0, deleted: 0, failed: 0 };
  }
  const mediaRepo2 = new MediaRepo();
  const olderThanIso = new Date(nowMs - MAX_AGE_MS).toISOString();
  const stale = await mediaRepo2.listStalePendingOrDeleted(sql, olderThanIso, limit);
  if (stale.length === 0) {
    return { scanned: 0, deleted: 0, failed: 0 };
  }
  const deletedIds = [];
  let failed = 0;
  let cursor = 0;
  async function worker() {
    while (cursor < stale.length) {
      const idx = cursor++;
      const item = stale[idx];
      if (!item) continue;
      try {
        await r2.deleteObject(item.objectKey);
        deletedIds.push(item.id);
      } catch (err) {
        failed += 1;
        logStructured("warn", "r2_orphan_delete_failed", {
          key: item.objectKey,
          error: err instanceof Error ? err.message : "unknown"
        });
      }
    }
  }
  __name(worker, "worker");
  const workers = Array.from({ length: Math.min(CONCURRENCY2, stale.length) }, () => worker());
  await Promise.all(workers);
  if (deletedIds.length > 0) {
    await mediaRepo2.markDeletedBatch(sql, deletedIds);
  }
  logStructured("info", "r2_orphan_cleanup_complete", {
    scanned: stale.length,
    deleted: deletedIds.length,
    failed
  });
  return { scanned: stale.length, deleted: deletedIds.length, failed };
}
__name(runR2OrphanCleanup, "runR2OrphanCleanup");

// src/service/privacyService.ts
var textEncoder2 = new TextEncoder();
var PrivacyService = class {
  static {
    __name(this, "PrivacyService");
  }
  exports = new PrivacyExportRepo();
  users = new UserRepo();
  workspaces = new WorkspaceRepo();
  flipbooks = new FlipbookRepo();
  async requestExport(sql, r2, identity) {
    const job = await withWorkspaceTx(
      sql,
      { userId: identity.clerkUserId },
      (tx) => this.exports.create(tx, identity.clerkUserId, null)
    );
    const backgroundTask = this.buildAndStreamExport(sql, r2, job, identity);
    return { view: { ...job }, backgroundTask };
  }
  async buildAndStreamExport(sql, r2, job, identity) {
    try {
      if (!r2.hasBucket()) {
        await withWorkspaceTx(
          sql,
          { userId: identity.clerkUserId },
          (tx) => this.exports.markFailed(tx, job.id, identity.clerkUserId, "R2 storage is unavailable.")
        );
        return;
      }
      const [profile, wsList, bookList] = await withWorkspaceTx(
        sql,
        { userId: identity.clerkUserId },
        async (tx) => {
          const p = await this.users.getById(tx, identity.clerkUserId).catch(() => null);
          const w = await this.workspaces.listForUser(tx, identity.clerkUserId).catch(() => []);
          const b2 = await this.flipbooks.list(tx, {
            userId: identity.clerkUserId,
            mine: true,
            search: "",
            status: "",
            collectionId: "",
            categoryId: "",
            page: 1,
            limit: 200
          }).then((r) => r.items).catch(() => []);
          return [p, w, b2];
        }
      );
      const objectKey = `exports/${identity.clerkUserId}/${job.id}.json`;
      const { readable, writable } = new TransformStream();
      const writer = writable.getWriter();
      const putPromise = r2.putObject(objectKey, readable, "application/json; charset=utf-8");
      let totalBytes = 0;
      const writeChunk = /* @__PURE__ */ __name(async (chunkStr) => {
        const bytes = textEncoder2.encode(chunkStr);
        totalBytes += bytes.byteLength;
        await writer.write(bytes);
      }, "writeChunk");
      const exportedAt = (/* @__PURE__ */ new Date()).toISOString();
      await writeChunk(
        `{"exportedAt":${JSON.stringify(exportedAt)},"exportId":${JSON.stringify(job.id)},"userId":${JSON.stringify(identity.clerkUserId)},"email":${JSON.stringify(identity.email)},"formatSchema":"flipverse.privacy-export.v1","profile":${JSON.stringify(profile)},"workspaces":${JSON.stringify(wsList)},"flipbooks":[`
      );
      for (let i = 0; i < bookList.length; i++) {
        const prefix = i === 0 ? "" : ",";
        await writeChunk(`${prefix}${JSON.stringify(bookList[i])}`);
      }
      await writeChunk("]}");
      await writer.close();
      await putPromise;
      const checksum = await sha256Hex(`${job.id}:${totalBytes}:${exportedAt}`);
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1e3).toISOString();
      await withWorkspaceTx(
        sql,
        { userId: identity.clerkUserId },
        (tx) => this.exports.markCompleted(
          tx,
          job.id,
          identity.clerkUserId,
          objectKey,
          totalBytes,
          checksum,
          expiresAt
        )
      );
    } catch (err) {
      logStructured("warn", "privacy_export_failed", {
        export_id: job.id,
        user_id: identity.clerkUserId,
        error: err instanceof Error ? err.message : "unknown"
      });
      await withWorkspaceTx(
        sql,
        { userId: identity.clerkUserId },
        (tx) => this.exports.markFailed(tx, job.id, identity.clerkUserId, "Failed to generate export archive.")
      ).catch(() => void 0);
    }
  }
  async toView(r2, rec) {
    const view = { ...rec };
    if (rec.status !== "completed") return view;
    if (rec.expiresAt && Date.now() > Date.parse(rec.expiresAt)) {
      view.status = "expired";
      return view;
    }
    if (rec.objectKey && r2.isPresignConfigured()) {
      try {
        view.downloadUrl = await r2.presignGetObject(rec.objectKey, 900);
        return view;
      } catch {
        view.downloadUrl = `/api/privacy/exports/${rec.id}/download`;
        return view;
      }
    }
    view.downloadUrl = `/api/privacy/exports/${rec.id}/download`;
    return view;
  }
  async listExports(sql, r2, userId) {
    const rows = await withWorkspaceTx(
      sql,
      { userId },
      (tx) => this.exports.listByUser(tx, userId, 10)
    );
    return Promise.all(rows.map((row) => this.toView(r2, row)));
  }
  async getExport(sql, r2, exportId, userId) {
    const rec = await withWorkspaceTx(
      sql,
      { userId },
      (tx) => this.exports.getOwnedMeta(tx, exportId, userId)
    );
    return this.toView(r2, rec);
  }
  async streamExportDownload(sql, r2, exportId, userId) {
    const rec = await withWorkspaceTx(
      sql,
      { userId },
      (tx) => this.exports.getOwnedMeta(tx, exportId, userId)
    );
    if (rec.status === "expired" || rec.expiresAt && Date.now() > Date.parse(rec.expiresAt)) {
      throw new AppError({
        status: 410,
        code: ErrorCodes.NotFound,
        message: "This privacy export has expired. Generate a fresh export."
      });
    }
    if (rec.status !== "completed") {
      throw conflict(ErrorCodes.Conflict, "Export is still processing.");
    }
    if (!rec.objectKey) {
      throw notFound("Export payload unavailable.");
    }
    if (!r2.hasBucket()) {
      throw serviceUnavailable("Export file is temporarily unavailable.");
    }
    const obj = await r2.getObject(rec.objectKey);
    if (!obj) {
      throw notFound("Export payload unavailable.");
    }
    return {
      body: obj.body,
      filename: `flipverse-export-${rec.id.slice(0, 8)}.json`,
      size: obj.size
    };
  }
};

// src/http/handlers/privacyHandler.ts
var privacySvc = new PrivacyService();
async function handleRequestPrivacyExport(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const { view, backgroundTask } = await privacySvc.requestExport(
    c.get("getSql")(),
    c.get("r2"),
    identity
  );
  scheduleBackground(c, backgroundTask);
  return writeJson(c, 202, { export: view });
}
__name(handleRequestPrivacyExport, "handleRequestPrivacyExport");
async function handleListPrivacyExports(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const exports = await privacySvc.listExports(
    c.get("getSql")(),
    c.get("r2"),
    identity.clerkUserId
  );
  return writeJson(c, 200, { exports });
}
__name(handleListPrivacyExports, "handleListPrivacyExports");
async function handleGetPrivacyExport(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const exportId = (c.req.param("exportId") ?? "").trim();
  const view = await privacySvc.getExport(
    c.get("getSql")(),
    c.get("r2"),
    exportId,
    identity.clerkUserId
  );
  return writeJson(c, 200, { export: view });
}
__name(handleGetPrivacyExport, "handleGetPrivacyExport");
async function handleDownloadPrivacyExport(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const exportId = (c.req.param("exportId") ?? "").trim();
  const { body, filename, size: size2 } = await privacySvc.streamExportDownload(
    c.get("getSql")(),
    c.get("r2"),
    exportId,
    identity.clerkUserId
  );
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store"
  });
  if (size2 !== void 0 && size2 >= 0) {
    headers.set("Content-Length", String(size2));
  }
  return new Response(body, { status: 200, headers });
}
__name(handleDownloadPrivacyExport, "handleDownloadPrivacyExport");

// src/platform/clerk/webhook.ts
var textEncoder3 = new TextEncoder();
var MAX_TIMESTAMP_SKEW_SECONDS = 300;
function decodeBase642(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
__name(decodeBase642, "decodeBase64");
function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
__name(bytesToBase64, "bytesToBase64");
function parseSvixSecret(secret) {
  const trimmed = secret.trim();
  const raw2 = trimmed.startsWith("whsec_") ? trimmed.slice("whsec_".length) : trimmed;
  return decodeBase642(raw2);
}
__name(parseSvixSecret, "parseSvixSecret");
async function verifyClerkWebhook(rawBody, headers, signingSecret, nowEpochSeconds = Math.floor(Date.now() / 1e3)) {
  if (!signingSecret.trim()) {
    throw new AppError({
      status: 503,
      code: ErrorCodes.WebhookNotConfigured,
      message: "Clerk webhook signing secret is not configured."
    });
  }
  const svixId = headers.get("svix-id")?.trim() ?? "";
  const svixTimestamp = headers.get("svix-timestamp")?.trim() ?? "";
  const svixSignature = headers.get("svix-signature")?.trim() ?? "";
  if (!svixId || !svixTimestamp || !svixSignature) {
    throw webhookSignatureInvalid("Missing Svix webhook signature headers.");
  }
  const tsNum = Number.parseInt(svixTimestamp, 10);
  if (!Number.isFinite(tsNum) || Math.abs(nowEpochSeconds - tsNum) > MAX_TIMESTAMP_SKEW_SECONDS) {
    throw webhookSignatureInvalid("Webhook timestamp outside allowed window.");
  }
  let secretBytes;
  try {
    secretBytes = parseSvixSecret(signingSecret);
  } catch {
    throw new AppError({
      status: 500,
      code: ErrorCodes.Internal,
      message: "Invalid Clerk webhook signing secret configuration."
    });
  }
  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signedPayload = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expectedBytes = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, textEncoder3.encode(signedPayload))
  );
  const expectedB64 = bytesToBase64(expectedBytes);
  const candidates = svixSignature.split(" ").map((part) => part.trim()).filter(Boolean);
  let matched = false;
  for (const part of candidates) {
    const comma = part.indexOf(",");
    if (comma === -1) continue;
    const version = part.slice(0, comma);
    const sig2 = part.slice(comma + 1);
    if (version === "v1" && constantTimeEqual(sig2, expectedB64)) {
      matched = true;
      break;
    }
  }
  if (!matched) {
    throw webhookSignatureInvalid("Invalid Clerk webhook signature.");
  }
  let parsed;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw badRequest("Invalid Clerk webhook payload.");
  }
  if (typeof parsed.type !== "string" || !parsed.type || !parsed.data || typeof parsed.data !== "object") {
    throw badRequest("Invalid Clerk webhook payload.");
  }
  return {
    type: parsed.type,
    timestamp: typeof parsed.timestamp === "number" ? parsed.timestamp : void 0,
    data: parsed.data,
    svixId,
    payloadHash: await sha256Hex(rawBody)
  };
}
__name(verifyClerkWebhook, "verifyClerkWebhook");

// src/repository/platformRepo.ts
function toIso10(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso10, "toIso");
var PlatformRepo = class {
  static {
    __name(this, "PlatformRepo");
  }
  async createConversionJob(db, input) {
    const id = newUUIDv4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const orgId = input.orgId && isUUID(input.orgId) ? input.orgId : null;
    try {
      await db`
        INSERT INTO public.conversion_jobs (
          id, flipbook_id, user_id, org_id, workspace_id, r2_source_key, status, progress, created_at, updated_at
        ) VALUES (
          ${id}::uuid, ${input.flipbookId}::uuid, ${input.userId}, ${orgId}::uuid,
          COALESCE(
            ${orgId}::uuid,
            (SELECT workspace_id FROM public.flipbooks WHERE id = ${input.flipbookId}::uuid LIMIT 1)
          ),
          ${input.r2SourceKey}, 'queued', 5, ${now}::timestamptz, ${now}::timestamptz
        )
      `;
      return {
        id,
        flipbookId: input.flipbookId,
        userId: input.userId,
        orgId: input.orgId ?? "",
        r2SourceKey: input.r2SourceKey,
        r2Prefix: input.r2Prefix,
        status: "queued",
        progress: 5,
        createdAt: now,
        updatedAt: now
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getConversionJobForUser(db, jobId, userId) {
    if (!isUUID(jobId)) throw notFound("Conversion job not found.");
    try {
      const rows = await db`
        SELECT id::text AS id, flipbook_id::text AS flipbook_id, user_id,
               COALESCE(org_id::text, '') AS org_id, r2_source_key, status, progress,
               manifest_url, error, created_at, updated_at
        FROM public.conversion_jobs
        WHERE id = ${jobId}::uuid AND user_id = ${userId}
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) throw notFound("Conversion job not found.");
      return {
        id: row.id,
        flipbookId: row.flipbook_id,
        userId: row.user_id,
        orgId: row.org_id,
        r2SourceKey: row.r2_source_key,
        r2Prefix: `flipbooks/${row.flipbook_id}/`,
        status: row.status,
        progress: Number(row.progress ?? 0),
        manifestUrl: row.manifest_url,
        error: row.error,
        createdAt: toIso10(row.created_at),
        updatedAt: toIso10(row.updated_at)
      };
    } catch (err) {
      throw mapPostgresError(err, "Conversion job not found.");
    }
  }
  async markConversionJobFailed(db, jobId, message2) {
    try {
      await db`
        UPDATE public.conversion_jobs
        SET status = 'failed', error = ${message2}, updated_at = now()
        WHERE id = ${jobId}::uuid
      `;
    } catch {
      return;
    }
  }
  async insertAnalyticsEvent(db, input) {
    const id = newUUIDv4();
    try {
      await db`
        INSERT INTO public.analytics_events (id, flipbook_id, event_type, page_number, device_type)
        VALUES (${id}::uuid, ${input.flipbookId}::uuid, ${input.eventType}, ${input.pageNumber}, ${input.deviceType})
        ON CONFLICT (id) DO NOTHING
      `;
      return id;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getFlipbookAnalytics(db, flipbookId) {
    try {
      const viewRows = await db`
        SELECT COALESCE(views_count, views, 0)::int AS views_count
        FROM public.flipbooks
        WHERE id = ${flipbookId}::uuid AND deleted_at IS NULL
        LIMIT 1
      `;
      const totalViews = Number(viewRows[0]?.views_count ?? 0);
      const devRows = await db`
        SELECT COALESCE(device_type, 'desktop') AS device_type, COUNT(*)::int AS cnt
        FROM public.analytics_events
        WHERE flipbook_id = ${flipbookId}::uuid
        GROUP BY device_type
      `;
      const deviceCounts = { desktop: 0, mobile: 0, tablet: 0 };
      let totalEvents = 0;
      for (const row of devRows) {
        const count = Number(row.cnt ?? 0);
        totalEvents += count;
        if (row.device_type === "mobile") deviceCounts.mobile += count;
        else if (row.device_type === "tablet") deviceCounts.tablet += count;
        else deviceCounts.desktop += count;
      }
      if (totalEvents === 0 && totalViews > 0) {
        deviceCounts.desktop = totalViews;
        totalEvents = totalViews;
      }
      return { flipbookId, totalViews, totalEvents, deviceCounts };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listDeveloperKeys(db, ownerId) {
    try {
      const rows = await db`
        SELECT id::text AS id, name, key_prefix, scopes, created_at
        FROM public.developer_api_keys
        WHERE owner_id = ${ownerId} AND revoked_at IS NULL
        ORDER BY created_at DESC
      `;
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        keyPrefix: r.key_prefix,
        scopes: Array.isArray(r.scopes) ? r.scopes : [],
        createdAt: toIso10(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async createDeveloperKey(db, ownerId, workspaceId, name, scopes) {
    const id = newUUIDv4();
    const rawKey2 = `fv_live_${randomHex(20)}`;
    const prefix = rawKey2.slice(0, 12);
    const keyHash = await sha256Hex(rawKey2);
    const wsId = workspaceId && isUUID(workspaceId) ? workspaceId : null;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    try {
      await db`
        INSERT INTO public.developer_api_keys (
          id, workspace_id, owner_id, created_by, name, key_prefix, key_hash, scopes, created_at
        ) VALUES (
          ${id}::uuid,
          COALESCE(
            ${wsId}::uuid,
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${ownerId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${ownerId}, ${ownerId}, ${name}, ${prefix}, ${keyHash}, ${toPgTextArray(scopes)}::text[], ${now}::timestamptz
        )
      `;
      return { id, name, apiKey: rawKey2, prefix, scopes, createdAt: now };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async deleteDeveloperKey(db, ownerId, keyId) {
    if (!isUUID(keyId)) return null;
    try {
      const rows = await db`
        UPDATE public.developer_api_keys
        SET revoked_at = now(), revoked_by = ${ownerId}
        WHERE id = ${keyId}::uuid AND owner_id = ${ownerId} AND revoked_at IS NULL
        RETURNING key_hash
      `;
      return rows[0]?.key_hash ?? null;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async rotateDeveloperKey(db, ownerId, workspaceId, keyId) {
    if (!isUUID(keyId)) throw notFound("API key not found.");
    try {
      const revoked = await db`
        UPDATE public.developer_api_keys
        SET revoked_at = now(), revoked_by = ${ownerId}
        WHERE id = ${keyId}::uuid AND owner_id = ${ownerId} AND revoked_at IS NULL
        RETURNING key_hash, name, scopes, workspace_id::text AS workspace_id
      `;
      const old = revoked[0];
      if (!old) throw notFound("API key not found.");
      const nextScopes = Array.isArray(old.scopes) && old.scopes.length > 0 ? old.scopes : ["flipbooks:read"];
      const targetWs = old.workspace_id || workspaceId;
      const created = await this.createDeveloperKey(db, ownerId, targetWs, old.name, nextScopes);
      return { oldKeyHash: old.key_hash, created };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listDeveloperWebhooks(db, ownerId) {
    try {
      const rows = await db`
        SELECT id::text AS id, url, events, active, created_at
        FROM public.developer_webhooks
        WHERE owner_id = ${ownerId} AND active = true
        ORDER BY created_at DESC
      `;
      return rows.map((r) => ({
        id: r.id,
        url: r.url,
        events: Array.isArray(r.events) ? r.events : [],
        active: Boolean(r.active),
        createdAt: toIso10(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async createDeveloperWebhook(db, ownerId, workspaceId, url, events) {
    const id = newUUIDv4();
    const rawSecret = `whsec_${randomHex(16)}`;
    const secretHash = await sha256Hex(rawSecret);
    const wsId = workspaceId && isUUID(workspaceId) ? workspaceId : null;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    try {
      await db`
        INSERT INTO public.developer_webhooks (
          id, workspace_id, owner_id, url, events, secret_hash, active, created_at
        ) VALUES (
          ${id}::uuid,
          COALESCE(
            ${wsId}::uuid,
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${ownerId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${ownerId}, ${url}, ${toPgTextArray(events)}::text[], ${secretHash}, true, ${now}::timestamptz
        )
      `;
      return {
        webhook: { id, url, events, active: true, secret: rawSecret, createdAt: now }
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async deleteDeveloperWebhook(db, ownerId, webhookId) {
    if (!isUUID(webhookId)) return;
    try {
      await db`
        DELETE FROM public.developer_webhooks
        WHERE id = ${webhookId}::uuid AND owner_id = ${ownerId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async resolveCustomDomain(db, domain) {
    try {
      const rows = await db`
        SELECT flipbook_id::text AS flipbook_id
        FROM public.custom_domains
        WHERE lower(domain) = lower(${domain})
        LIMIT 1
      `;
      return rows[0]?.flipbook_id ?? null;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async addCustomDomain(db, ownerId, flipbookId, domain) {
    const id = newUUIDv4();
    const cleanDomain = domain.trim().toLowerCase();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    try {
      const rows = await db`
        INSERT INTO public.custom_domains (id, domain, flipbook_id, workspace_id, owner_id, status, cname_target, created_at)
        VALUES (
          ${id}::uuid, ${cleanDomain}, ${flipbookId}::uuid,
          (SELECT workspace_id FROM public.flipbooks WHERE id = ${flipbookId}::uuid LIMIT 1),
          ${ownerId}, 'pending', 'domains.flipverse.app', ${now}::timestamptz
        )
        ON CONFLICT (domain) DO UPDATE SET
          flipbook_id = EXCLUDED.flipbook_id
        WHERE public.custom_domains.owner_id = ${ownerId}
        RETURNING id::text AS id, domain, flipbook_id::text AS flipbook_id, owner_id, status, cname_target, created_at
      `;
      const row = rows[0];
      if (!row) throw badRequest("Custom domain is already registered by another account.");
      return {
        id: row.id,
        domain: row.domain,
        flipbookId: row.flipbook_id,
        ownerId: row.owner_id,
        status: row.status,
        cnameTarget: row.cname_target,
        createdAt: toIso10(row.created_at)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listFlipbookCustomDomains(db, ownerId, flipbookId) {
    try {
      const rows = await db`
        SELECT id::text AS id, domain, flipbook_id::text AS flipbook_id, owner_id, status, cname_target, created_at
        FROM public.custom_domains
        WHERE flipbook_id = ${flipbookId}::uuid AND owner_id = ${ownerId}
        ORDER BY created_at DESC
      `;
      return rows.map((r) => ({
        id: r.id,
        domain: r.domain,
        flipbookId: r.flipbook_id,
        ownerId: r.owner_id,
        status: r.status,
        cnameTarget: r.cname_target,
        createdAt: toIso10(r.created_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getCustomDomainStatus(db, ownerId, domain) {
    try {
      const rows = await db`
        SELECT id::text AS id, domain, flipbook_id::text AS flipbook_id, owner_id, status, cname_target, created_at
        FROM public.custom_domains
        WHERE lower(domain) = lower(${domain}) AND owner_id = ${ownerId}
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) throw notFound("Custom domain not found.");
      return {
        id: row.id,
        domain: row.domain,
        flipbookId: row.flipbook_id,
        ownerId: row.owner_id,
        status: row.status,
        cnameTarget: row.cname_target,
        createdAt: toIso10(row.created_at)
      };
    } catch (err) {
      throw mapPostgresError(err, "Custom domain not found.");
    }
  }
  async deleteCustomDomain(db, ownerId, domain) {
    try {
      await db`
        DELETE FROM public.custom_domains
        WHERE lower(domain) = lower(${domain}) AND owner_id = ${ownerId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getBillingOverview(db, userId) {
    try {
      const profileRows = await db`
        SELECT
          COALESCE(p.plan_tier, 'free') AS plan_tier,
          COALESCE(p.billing_status, 'free') AS billing_status,
          COALESCE((SELECT COUNT(*)::int FROM public.flipbooks f WHERE f.user_id = ${userId} AND f.deleted_at IS NULL), 0) AS ebooks_count,
          COALESCE((SELECT SUM(f.size_bytes)::bigint FROM public.flipbooks f WHERE f.user_id = ${userId} AND f.deleted_at IS NULL), 0) AS storage_bytes
        FROM public.profiles p
        WHERE p.id = ${userId}
        LIMIT 1
      `;
      const shareRows = await db`
        SELECT COUNT(*)::int AS cnt
        FROM public.share_links
        WHERE created_by = ${userId}
          AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
      `;
      const subRows = await db`
        SELECT id::text AS id, plan_tier, interval, status, razorpay_subscription_id, current_period_end
        FROM public.subscriptions
        WHERE user_id = ${userId}
        ORDER BY updated_at DESC
        LIMIT 1
      `;
      const plan = profileRows[0]?.plan_tier ?? "free";
      const billingStatus = profileRows[0]?.billing_status ?? "free";
      const sub = subRows[0] ? {
        id: subRows[0].id,
        planTier: subRows[0].plan_tier,
        interval: subRows[0].interval,
        status: subRows[0].status,
        razorpaySubscriptionId: subRows[0].razorpay_subscription_id,
        currentPeriodEnd: subRows[0].current_period_end ? toIso10(subRows[0].current_period_end) : null
      } : null;
      let maxLifetimeEbooks = 3;
      let dailyShareLimit = 0;
      let storageLimitBytes = 1024 * 1024 * 1024;
      if (plan === "standard") {
        maxLifetimeEbooks = null;
        dailyShareLimit = STANDARD_DAILY_SHARE_LIMIT;
        storageLimitBytes = 25 * 1024 * 1024 * 1024;
      } else if (plan === "enterprise") {
        maxLifetimeEbooks = null;
        dailyShareLimit = null;
        storageLimitBytes = 250 * 1024 * 1024 * 1024;
      }
      return {
        plan,
        billingStatus,
        billingCycle: sub?.interval === "month" ? "monthly" : "annual",
        subscription: sub,
        ebooksCount: Number(profileRows[0]?.ebooks_count ?? 0),
        storageBytes: Number(profileRows[0]?.storage_bytes ?? 0),
        dailySharesUsed: Number(shareRows[0]?.cnt ?? 0),
        dailyShareLimit,
        maxLifetimeEbooks,
        storageLimitBytes
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async recordSubscription(db, input) {
    try {
      await db`
        INSERT INTO public.subscriptions (
          id, user_id, plan_tier, interval, status, razorpay_subscription_id, updated_at
        ) VALUES (
          ${newUUIDv4()}::uuid, ${input.userId}, ${input.planTier}, ${input.interval},
          ${input.status}, ${input.razorpaySubscriptionId}, now()
        )
        ON CONFLICT (razorpay_subscription_id) DO UPDATE SET
          plan_tier = EXCLUDED.plan_tier,
          interval = EXCLUDED.interval,
          status = EXCLUDED.status,
          updated_at = now()
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getActiveSubscription(db, userId) {
    try {
      const rows = await db`
        SELECT id::text AS id, plan_tier, interval, status, razorpay_subscription_id, current_period_end
        FROM public.subscriptions
        WHERE user_id = ${userId} AND status IN ('active', 'authenticated', 'created')
        ORDER BY updated_at DESC
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) return null;
      return {
        id: row.id,
        planTier: row.plan_tier,
        interval: row.interval,
        status: row.status,
        razorpaySubscriptionId: row.razorpay_subscription_id,
        currentPeriodEnd: row.current_period_end ? toIso10(row.current_period_end) : null
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async updatePlanFromSubscription(db, userId, subscriptionId, planTier, role, billingStatus) {
    try {
      await db`
        UPDATE public.subscriptions
        SET status = ${billingStatus}, plan_tier = ${planTier}, updated_at = now()
        WHERE user_id = ${userId} AND razorpay_subscription_id = ${subscriptionId}
      `;
      await db`
        UPDATE public.profiles
        SET plan_tier = ${planTier}, role = ${role}, billing_status = ${billingStatus}, updated_at = now()
        WHERE id = ${userId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async getRazorpayPlanId(db, planSlug, interval) {
    try {
      const rows = await db`
        SELECT razorpay_plan_monthly, razorpay_plan_annual
        FROM public.plans
        WHERE slug = ${planSlug}
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) return null;
      return interval === "annual" ? row.razorpay_plan_annual : row.razorpay_plan_monthly;
    } catch {
      return null;
    }
  }
  async markSubscriptionCancelled(db, userId, razorpaySubscriptionId, immediate) {
    try {
      if (razorpaySubscriptionId) {
        await db`
          UPDATE public.subscriptions
          SET status = ${immediate ? "cancelled" : "active"}, updated_at = now()
          WHERE user_id = ${userId} AND razorpay_subscription_id = ${razorpaySubscriptionId}
        `;
      }
      if (immediate) {
        await db`
          UPDATE public.profiles
          SET plan_tier = 'free', role = 'viewer', billing_status = 'cancelled', updated_at = now()
          WHERE id = ${userId}
        `;
      } else {
        await db`
          UPDATE public.profiles
          SET billing_status = 'cancelled', updated_at = now()
          WHERE id = ${userId}
        `;
      }
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
};

// src/repository/webhookEventRepo.ts
function toIso11(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso11, "toIso");
function parsePayload(raw2) {
  if (!raw2) return {};
  if (typeof raw2 === "string") {
    try {
      const parsed = JSON.parse(raw2);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw2 === "object" && !Array.isArray(raw2) ? raw2 : {};
}
__name(parsePayload, "parsePayload");
var WebhookEventRepo = class {
  static {
    __name(this, "WebhookEventRepo");
  }
  async tryAcquire(db, eventId, eventType, eventTimestamp = 0) {
    if (!eventId) return true;
    try {
      const rows = await db`
        INSERT INTO public.processed_webhook_events (svix_id, event_type, event_timestamp)
        VALUES (${eventId}, ${eventType}, ${eventTimestamp})
        ON CONFLICT (svix_id) DO NOTHING
        RETURNING svix_id
      `;
      return Boolean(rows[0]?.svix_id);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async markStatus(db, eventId, entityId, payloadHash, status, errorMessage = "") {
    if (!eventId) return;
    try {
      await db`
        UPDATE public.processed_webhook_events
        SET clerk_entity_id = NULLIF(${entityId}, ''),
            payload_hash = NULLIF(${payloadHash}, ''),
            status = ${status},
            error_message = NULLIF(${errorMessage}, '')
        WHERE svix_id = ${eventId}
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async recordDeadLetter(db, provider, eventId, eventType, payload, errorMessage) {
    const id = eventId || newUUIDv4();
    const nextRetry = new Date(Date.now() + 3e4).toISOString();
    try {
      await db`
        INSERT INTO public.webhook_dead_letters (
          provider, event_id, event_type, payload, error_message, attempts, status, next_retry_at, last_error_at, updated_at
        )
        VALUES (
          ${provider}, ${id}, ${eventType}, ${JSON.stringify(payload)}::jsonb,
          ${errorMessage}, 1, 'pending', ${nextRetry}::timestamptz, now(), now()
        )
        ON CONFLICT (provider, event_id) DO UPDATE SET
          attempts = public.webhook_dead_letters.attempts + 1,
          error_message = EXCLUDED.error_message,
          status = CASE WHEN public.webhook_dead_letters.attempts + 1 >= 5 THEN 'exhausted' ELSE 'pending' END,
          next_retry_at = now() + (interval '30 seconds' * power(2, least(public.webhook_dead_letters.attempts, 6))),
          last_error_at = now(),
          updated_at = now()
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listDeadLetters(db, limit = 50) {
    const safeLimit = limit > 0 && limit <= 100 ? limit : 50;
    try {
      const rows = await db`
        SELECT id::text AS id, provider, event_id, event_type, payload, error_message,
               attempts, status, next_retry_at, created_at, updated_at
        FROM public.webhook_dead_letters
        ORDER BY created_at DESC
        LIMIT ${safeLimit}
      `;
      return rows.map((row) => ({
        id: row.id,
        provider: row.provider,
        eventId: row.event_id,
        eventType: row.event_type,
        payload: parsePayload(row.payload),
        errorMessage: row.error_message,
        attempts: Number(row.attempts ?? 1),
        status: row.status,
        nextRetryAt: row.next_retry_at ? toIso11(row.next_retry_at) : null,
        createdAt: toIso11(row.created_at),
        updatedAt: toIso11(row.updated_at)
      }));
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
};

// src/service/webhookService.ts
function extractPrimaryEmail(data) {
  const arr = data.email_addresses;
  if (!Array.isArray(arr) || arr.length === 0) return "";
  const first = arr[0];
  if (first && typeof first === "object" && "email_address" in first) {
    const addr = first.email_address;
    return typeof addr === "string" ? addr : "";
  }
  return "";
}
__name(extractPrimaryEmail, "extractPrimaryEmail");
function extractFullName(data) {
  const first = typeof data.first_name === "string" ? data.first_name.trim() : "";
  const last = typeof data.last_name === "string" ? data.last_name.trim() : "";
  if (first && last) return `${first} ${last}`;
  return first || last;
}
__name(extractFullName, "extractFullName");
function extractEmailVerified(data) {
  const arr = data.email_addresses;
  if (!Array.isArray(arr) || arr.length === 0) return false;
  const first = arr[0];
  if (!first || typeof first !== "object") return false;
  const verification = first.verification;
  if (!verification || typeof verification !== "object") return false;
  return verification.status === "verified";
}
__name(extractEmailVerified, "extractEmailVerified");
function mapClerkOrgRole(raw2) {
  const norm = raw2.trim().toLowerCase();
  if (norm === "org:admin" || norm === "admin") return Roles.Admin;
  if (norm === "org:editor" || norm === "editor" || norm === "basic_member" || norm === "org:member") {
    return Roles.Editor;
  }
  return Roles.Viewer;
}
__name(mapClerkOrgRole, "mapClerkOrgRole");
var WebhookService = class {
  static {
    __name(this, "WebhookService");
  }
  ledger = new WebhookEventRepo();
  users = new UserRepo();
  workspaces = new WorkspaceRepo();
  platform = new PlatformRepo();
  async processClerkEvent(sql, kv, evt) {
    const started = Date.now();
    const entityId = typeof evt.data.id === "string" ? evt.data.id : "";
    let processed = false;
    let outcome = "processed";
    try {
      await withTx(sql, async (tx) => {
        const acquired = await this.ledger.tryAcquire(
          tx,
          evt.svixId,
          evt.type,
          evt.timestamp ?? 0
        );
        if (!acquired) {
          outcome = "duplicate_ignored";
          return;
        }
        const eventTime = evt.timestamp && evt.timestamp > 0 ? new Date(evt.timestamp) : typeof evt.data.updated_at === "number" && evt.data.updated_at > 0 ? new Date(evt.data.updated_at) : /* @__PURE__ */ new Date();
        switch (evt.type) {
          case "user.created":
          case "user.updated": {
            if (entityId) {
              const email = extractPrimaryEmail(evt.data);
              const name = extractFullName(evt.data);
              const avatarUrl = typeof evt.data.image_url === "string" ? evt.data.image_url : "";
              const emailVerified = extractEmailVerified(evt.data);
              const applied = await this.users.upsertClerkIdentity(tx, {
                userId: entityId,
                email,
                name,
                avatarUrl,
                emailVerified,
                clerkUpdatedAt: eventTime
              });
              if (!applied) outcome = "ignored_stale";
              await this.workspaces.ensurePersonal(tx, entityId, email, name);
            }
            break;
          }
          case "user.deleted": {
            if (entityId) {
              await this.users.softDeleteUser(tx, entityId);
            }
            break;
          }
          case "organization.created":
          case "organization.updated": {
            if (entityId) {
              const orgName = typeof evt.data.name === "string" && evt.data.name.trim() ? evt.data.name.trim() : "Enterprise Workspace";
              const orgSlug = typeof evt.data.slug === "string" && evt.data.slug.trim() ? evt.data.slug.trim() : `org-${entityId.toLowerCase()}`;
              const createdBy = typeof evt.data.created_by === "string" ? evt.data.created_by : "";
              if (createdBy) {
                await this.workspaces.ensureEnterpriseForOrg(
                  tx,
                  entityId,
                  orgName,
                  orgSlug,
                  createdBy
                );
              }
            }
            break;
          }
          case "organization.deleted": {
            if (entityId) {
              await this.workspaces.softDeleteByClerkOrgId(tx, entityId);
            }
            break;
          }
          case "organizationMembership.created":
          case "organizationMembership.updated": {
            const orgMap = evt.data.organization;
            const pubUser = evt.data.public_user_data;
            const clerkOrgId = typeof orgMap?.id === "string" ? orgMap.id : "";
            const memberUserId = typeof pubUser?.user_id === "string" ? pubUser.user_id : "";
            const memberEmail = typeof pubUser?.identifier === "string" ? pubUser.identifier : "";
            const roleRaw = typeof evt.data.role === "string" ? evt.data.role : "";
            if (clerkOrgId && memberUserId) {
              await this.workspaces.syncClerkMembership(
                tx,
                clerkOrgId,
                memberUserId,
                memberEmail,
                mapClerkOrgRole(roleRaw)
              );
            }
            break;
          }
          case "organizationMembership.deleted": {
            const orgMap = evt.data.organization;
            const pubUser = evt.data.public_user_data;
            const clerkOrgId = typeof orgMap?.id === "string" ? orgMap.id : "";
            const memberUserId = typeof pubUser?.user_id === "string" ? pubUser.user_id : "";
            if (clerkOrgId && memberUserId) {
              await this.workspaces.revokeClerkMembership(tx, clerkOrgId, memberUserId);
            }
            break;
          }
          case "session.revoked":
          case "session.removed":
          case "session.ended": {
            if (entityId && kv) {
              await kv.put(`revoked_sid:${entityId}`, "1", { expirationTtl: 300 }).catch(() => void 0);
            }
            outcome = "session_revoked";
            break;
          }
          default:
            break;
        }
        const ledgerStatus = outcome === "ignored_stale" ? "ignored_stale" : "processed";
        await this.ledger.markStatus(tx, evt.svixId, entityId, evt.payloadHash, ledgerStatus, "");
        processed = outcome !== "duplicate_ignored";
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "webhook processing failed";
      await this.ledger.recordDeadLetter(sql, "clerk", evt.svixId, evt.type, evt.data, errMsg).catch(() => void 0);
      logStructured("error", "clerk_webhook_sync", {
        svix_id: evt.svixId,
        event_type: evt.type,
        clerk_entity_id: entityId,
        sync_source: "webhook",
        outcome: "failed",
        duration_ms: Date.now() - started
      });
      throw err;
    }
    if (processed) {
      if (evt.type.startsWith("user.") && entityId) {
        await invalidateUserAuthCache(kv, entityId);
      } else if (evt.type.startsWith("organizationMembership.")) {
        const pubUser = evt.data.public_user_data;
        const uid2 = typeof pubUser?.user_id === "string" ? pubUser.user_id : "";
        if (uid2) await invalidateUserAuthCache(kv, uid2);
      }
    }
    logStructured("info", "clerk_webhook_sync", {
      svix_id: evt.svixId,
      event_type: evt.type,
      clerk_entity_id: entityId,
      sync_source: "webhook",
      outcome,
      duration_ms: Date.now() - started
    });
    return processed;
  }
  async processRazorpayEvent(sql, kv, eventId, rawBody, payload) {
    const eventType = payload.event ?? "unknown";
    const namespacedId = eventId ? `razorpay:${eventId}` : "";
    const sub = payload.payload?.subscription?.entity;
    const subId = typeof sub?.id === "string" ? sub.id : "";
    const status = typeof sub?.status === "string" ? sub.status : "";
    const notes = sub?.notes ?? {};
    const userId = typeof notes.userId === "string" ? notes.userId : "";
    const plan = notes.plan === "enterprise" ? "enterprise" : notes.plan === "standard" ? "standard" : "free";
    const payloadHash = await sha256Hex(rawBody);
    let processed = false;
    try {
      await withTx(sql, async (tx) => {
        const acquired = await this.ledger.tryAcquire(tx, namespacedId, eventType, Date.now());
        if (!acquired) return;
        if (userId && subId && status) {
          const isDowngrade = status === "cancelled" || status === "halted" || status === "expired" || status === "completed";
          const effectivePlan = isDowngrade ? "free" : plan;
          const effectiveRole = effectivePlan === "enterprise" ? "admin" : effectivePlan === "standard" ? "editor" : "viewer";
          await this.platform.updatePlanFromSubscription(
            tx,
            userId,
            subId,
            effectivePlan,
            effectiveRole,
            status
          );
        }
        await this.ledger.markStatus(tx, namespacedId, userId || subId, payloadHash, "processed", "");
        processed = true;
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "razorpay webhook processing failed";
      await this.ledger.recordDeadLetter(
        sql,
        "razorpay",
        eventId,
        eventType,
        payload,
        errMsg
      ).catch(() => void 0);
      throw err;
    }
    if (processed && userId && kv) {
      await invalidateUserAuthCache(kv, userId);
    }
    return processed;
  }
  async listDeadLetters(sql, limit = 50) {
    return this.ledger.listDeadLetters(sql, limit);
  }
};

// src/http/handlers/webhookHandler.ts
var webhookSvc = new WebhookService();
var MAX_WEBHOOK_BYTES = 1024 * 1024;
async function handleClerkWebhook(c) {
  const rawBody = await c.req.text();
  if (rawBody.length > MAX_WEBHOOK_BYTES) {
    throw badRequest("Webhook payload exceeds 1 MB limit.");
  }
  const cfg = c.get("config");
  let evt;
  try {
    evt = await verifyClerkWebhook(rawBody, c.req.raw.headers, cfg.clerkWebhookSigningSecret);
  } catch (err) {
    logStructured("warn", "clerk_webhook_rejected", {
      request_id: c.get("requestId"),
      svix_id: c.req.header("svix-id") ?? "",
      outcome: "rejected"
    });
    throw err;
  }
  const processed = await webhookSvc.processClerkEvent(
    c.get("getSql")(),
    c.env.CACHE_KV,
    evt
  );
  return writeJson(c, 200, {
    received: true,
    processed,
    type: evt.type
  });
}
__name(handleClerkWebhook, "handleClerkWebhook");
async function handleRazorpayWebhook(c) {
  const cfg = c.get("config");
  if (!cfg.razorpayWebhookSecret.trim()) {
    throw new AppError({
      status: 503,
      code: ErrorCodes.WebhookNotConfigured,
      message: "Razorpay webhook secret is not configured."
    });
  }
  const rawBody = await c.req.text();
  if (rawBody.length > MAX_WEBHOOK_BYTES) {
    throw badRequest("Webhook payload exceeds 1 MB limit.");
  }
  const providedSig = (c.req.header("x-razorpay-signature") ?? "").trim();
  const expectedSig = await hmacSignHex(rawBody, cfg.razorpayWebhookSecret);
  if (!providedSig || !constantTimeEqual(expectedSig, providedSig)) {
    throw webhookSignatureInvalid("Invalid Razorpay webhook signature.");
  }
  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    throw badRequest("Invalid Razorpay webhook payload.");
  }
  const eventId = (c.req.header("x-razorpay-event-id") ?? "").trim();
  const processed = await webhookSvc.processRazorpayEvent(
    c.get("getSql")(),
    c.env.CACHE_KV,
    eventId,
    rawBody,
    payload
  );
  return writeJson(c, 200, {
    received: true,
    processed,
    event: payload.event ?? "unknown"
  });
}
__name(handleRazorpayWebhook, "handleRazorpayWebhook");
async function handleListWebhookDeadLetters(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  if (!c.get("config").adminUserIds.includes(identity.clerkUserId)) {
    throw forbidden(
      ErrorCodes.Forbidden,
      "Admin privileges required to inspect webhook dead letters."
    );
  }
  const deadLetters = await webhookSvc.listDeadLetters(c.get("getSql")(), 50);
  return writeJson(c, 200, { deadLetters });
}
__name(handleListWebhookDeadLetters, "handleListWebhookDeadLetters");

// node_modules/postgres/cf/polyfills.js
import { EventEmitter } from "node:events";
import { Buffer as Buffer2 } from "node:buffer";
var Crypto = globalThis.crypto;
var ids = 1;
var tasks = /* @__PURE__ */ new Set();
var v4Seg = "(?:[0-9]|[1-9][0-9]|1[0-9][0-9]|2[0-4][0-9]|25[0-5])";
var v4Str = `(${v4Seg}[.]){3}${v4Seg}`;
var IPv4Reg = new RegExp(`^${v4Str}$`);
var v6Seg = "(?:[0-9a-fA-F]{1,4})";
var IPv6Reg = new RegExp(
  `^((?:${v6Seg}:){7}(?:${v6Seg}|:)|(?:${v6Seg}:){6}(?:${v4Str}|:${v6Seg}|:)|(?:${v6Seg}:){5}(?::${v4Str}|(:${v6Seg}){1,2}|:)|(?:${v6Seg}:){4}(?:(:${v6Seg}){0,1}:${v4Str}|(:${v6Seg}){1,3}|:)|(?:${v6Seg}:){3}(?:(:${v6Seg}){0,2}:${v4Str}|(:${v6Seg}){1,4}|:)|(?:${v6Seg}:){2}(?:(:${v6Seg}){0,3}:${v4Str}|(:${v6Seg}){1,5}|:)|(?:${v6Seg}:){1}(?:(:${v6Seg}){0,4}:${v4Str}|(:${v6Seg}){1,6}|:)|(?::((?::${v6Seg}){0,5}:${v4Str}|(?::${v6Seg}){1,7}|:)))(%[0-9a-zA-Z-.:]{1,})?$`
);
var textEncoder4 = new TextEncoder();
var crypto2 = {
  randomBytes: /* @__PURE__ */ __name((l) => Crypto.getRandomValues(Buffer2.alloc(l)), "randomBytes"),
  pbkdf2Sync: /* @__PURE__ */ __name(async (password, salt, iterations, keylen) => Crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations
    },
    await Crypto.subtle.importKey(
      "raw",
      textEncoder4.encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    ),
    keylen * 8,
    ["deriveBits"]
  ), "pbkdf2Sync"),
  createHash: /* @__PURE__ */ __name((type) => ({
    update: /* @__PURE__ */ __name((x) => ({
      digest: /* @__PURE__ */ __name((encoding) => {
        if (!(x instanceof Uint8Array)) {
          x = textEncoder4.encode(x);
        }
        let prom;
        if (type === "sha256") {
          prom = Crypto.subtle.digest("SHA-256", x);
        } else if (type === "md5") {
          prom = Crypto.subtle.digest("md5", x);
        } else {
          throw Error("createHash only supports sha256 or md5 in this environment, not ${type}.");
        }
        if (encoding === "hex") {
          return prom.then((arrayBuf) => Buffer2.from(arrayBuf).toString("hex"));
        } else if (encoding) {
          throw Error(`createHash only supports hex encoding or unencoded in this environment, not ${encoding}`);
        } else {
          return prom;
        }
      }, "digest")
    }), "update")
  }), "createHash"),
  createHmac: /* @__PURE__ */ __name((type, key) => ({
    update: /* @__PURE__ */ __name((x) => ({
      digest: /* @__PURE__ */ __name(async () => Buffer2.from(
        await Crypto.subtle.sign(
          "HMAC",
          await Crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
          textEncoder4.encode(x)
        )
      ), "digest")
    }), "update")
  }), "createHmac")
};
var performance2 = globalThis.performance;
var process = {
  env: {}
};
var os = {
  userInfo() {
    return { username: "postgres" };
  }
};
var fs = {
  readFile() {
    throw new Error("Reading files not supported on CloudFlare");
  }
};
var net = {
  isIP: /* @__PURE__ */ __name((x) => IPv4Reg.test(x) ? 4 : IPv6Reg.test(x) ? 6 : 0, "isIP"),
  Socket
};
var tls = {
  connect({ socket: tcp, servername }) {
    tcp.writer.releaseLock();
    tcp.reader.releaseLock();
    tcp.readyState = "upgrading";
    tcp.raw = tcp.raw.startTls({ servername });
    tcp.raw.closed.then(
      () => tcp.emit("close"),
      (e) => tcp.emit("error", e)
    );
    tcp.writer = tcp.raw.writable.getWriter();
    tcp.reader = tcp.raw.readable.getReader();
    tcp.writer.ready.then(() => {
      tcp.read();
      tcp.readyState = "upgrade";
    });
    return tcp;
  }
};
function Socket() {
  const tcp = Object.assign(new EventEmitter(), {
    readyState: "open",
    raw: null,
    writer: null,
    reader: null,
    connect,
    write,
    end,
    destroy,
    read
  });
  return tcp;
  async function connect(port, host) {
    try {
      tcp.readyState = "opening";
      const { connect: connect2 } = await import("cloudflare:sockets");
      tcp.raw = connect2(host + ":" + port, tcp.ssl ? { secureTransport: "starttls" } : {});
      tcp.raw.closed.then(
        () => {
          tcp.readyState !== "upgrade" ? close() : (tcp.readyState = "open", tcp.emit("secureConnect"));
        },
        (e) => tcp.emit("error", e)
      );
      tcp.writer = tcp.raw.writable.getWriter();
      tcp.reader = tcp.raw.readable.getReader();
      tcp.ssl ? readFirst() : read();
      tcp.writer.ready.then(() => {
        tcp.readyState = "open";
        tcp.emit("connect");
      });
    } catch (err) {
      error(err);
    }
  }
  __name(connect, "connect");
  function close() {
    if (tcp.readyState === "closed")
      return;
    tcp.readyState = "closed";
    tcp.emit("close");
  }
  __name(close, "close");
  function write(data, cb) {
    tcp.writer.write(data).then(cb, error);
    return true;
  }
  __name(write, "write");
  function end(data) {
    return data ? tcp.write(data, () => tcp.raw.close()) : tcp.raw.close();
  }
  __name(end, "end");
  function destroy() {
    tcp.destroyed = true;
    tcp.end();
  }
  __name(destroy, "destroy");
  async function read() {
    try {
      let done, value;
      while ({ done, value } = await tcp.reader.read(), !done)
        tcp.emit("data", Buffer2.from(value));
    } catch (err) {
      error(err);
    }
  }
  __name(read, "read");
  async function readFirst() {
    const { value } = await tcp.reader.read();
    tcp.emit("data", Buffer2.from(value));
  }
  __name(readFirst, "readFirst");
  function error(err) {
    tcp.emit("error", err);
    tcp.emit("close");
  }
  __name(error, "error");
}
__name(Socket, "Socket");
function setImmediate(fn) {
  const id = ids++;
  tasks.add(id);
  queueMicrotask(() => {
    if (tasks.has(id)) {
      fn();
      tasks.delete(id);
    }
  });
  return id;
}
__name(setImmediate, "setImmediate");
function clearImmediate(id) {
  tasks.delete(id);
}
__name(clearImmediate, "clearImmediate");

// node_modules/postgres/cf/src/types.js
import { Buffer as Buffer3 } from "node:buffer";

// node_modules/postgres/cf/src/query.js
var originCache = /* @__PURE__ */ new Map();
var originStackCache = /* @__PURE__ */ new Map();
var originError = /* @__PURE__ */ Symbol("OriginError");
var CLOSE = {};
var Query = class extends Promise {
  static {
    __name(this, "Query");
  }
  constructor(strings, args, handler, canceller, options = {}) {
    let resolve, reject;
    super((a, b2) => {
      resolve = a;
      reject = b2;
    });
    this.tagged = Array.isArray(strings) && Array.isArray(strings.raw);
    this.strings = strings;
    this.args = args;
    this.handler = handler;
    this.canceller = canceller;
    this.options = options;
    this.state = null;
    this.statement = null;
    this.resolve = (x) => (this.active = false, resolve(x));
    this.reject = (x) => (this.active = false, reject(x));
    this.active = false;
    this.cancelled = null;
    this.executed = false;
    this.signature = "";
    this[originError] = this.handler.debug ? new Error() : this.tagged && cachedError(this.strings);
  }
  get origin() {
    return (this.handler.debug ? this[originError].stack : this.tagged && originStackCache.has(this.strings) ? originStackCache.get(this.strings) : originStackCache.set(this.strings, this[originError].stack).get(this.strings)) || "";
  }
  static get [Symbol.species]() {
    return Promise;
  }
  cancel() {
    return this.canceller && (this.canceller(this), this.canceller = null);
  }
  simple() {
    this.options.simple = true;
    this.options.prepare = false;
    return this;
  }
  async readable() {
    this.simple();
    this.streaming = true;
    return this;
  }
  async writable() {
    this.simple();
    this.streaming = true;
    return this;
  }
  cursor(rows = 1, fn) {
    this.options.simple = false;
    if (typeof rows === "function") {
      fn = rows;
      rows = 1;
    }
    this.cursorRows = rows;
    if (typeof fn === "function")
      return this.cursorFn = fn, this;
    let prev;
    return {
      [Symbol.asyncIterator]: () => ({
        next: /* @__PURE__ */ __name(() => {
          if (this.executed && !this.active)
            return { done: true };
          prev && prev();
          const promise = new Promise((resolve, reject) => {
            this.cursorFn = (value) => {
              resolve({ value, done: false });
              return new Promise((r) => prev = r);
            };
            this.resolve = () => (this.active = false, resolve({ done: true }));
            this.reject = (x) => (this.active = false, reject(x));
          });
          this.execute();
          return promise;
        }, "next"),
        return() {
          prev && prev(CLOSE);
          return { done: true };
        }
      })
    };
  }
  describe() {
    this.options.simple = false;
    this.onlyDescribe = this.options.prepare = true;
    return this;
  }
  stream() {
    throw new Error(".stream has been renamed to .forEach");
  }
  forEach(fn) {
    this.forEachFn = fn;
    this.handle();
    return this;
  }
  raw() {
    this.isRaw = true;
    return this;
  }
  values() {
    this.isRaw = "values";
    return this;
  }
  async handle() {
    !this.executed && (this.executed = true) && await 1 && this.handler(this);
  }
  execute() {
    this.handle();
    return this;
  }
  then() {
    this.handle();
    return super.then.apply(this, arguments);
  }
  catch() {
    this.handle();
    return super.catch.apply(this, arguments);
  }
  finally() {
    this.handle();
    return super.finally.apply(this, arguments);
  }
};
function cachedError(xs) {
  if (originCache.has(xs))
    return originCache.get(xs);
  const x = Error.stackTraceLimit;
  Error.stackTraceLimit = 4;
  originCache.set(xs, new Error());
  Error.stackTraceLimit = x;
  return originCache.get(xs);
}
__name(cachedError, "cachedError");

// node_modules/postgres/cf/src/errors.js
var PostgresError = class extends Error {
  static {
    __name(this, "PostgresError");
  }
  constructor(x) {
    super(x.message);
    this.name = this.constructor.name;
    Object.assign(this, x);
  }
};
var Errors = {
  connection,
  postgres,
  generic,
  notSupported
};
function connection(x, options, socket) {
  const { host, port } = socket || options;
  const error = Object.assign(
    new Error("write " + x + " " + (options.path || host + ":" + port)),
    {
      code: x,
      errno: x,
      address: options.path || host
    },
    options.path ? {} : { port }
  );
  Error.captureStackTrace(error, connection);
  return error;
}
__name(connection, "connection");
function postgres(x) {
  const error = new PostgresError(x);
  Error.captureStackTrace(error, postgres);
  return error;
}
__name(postgres, "postgres");
function generic(code, message2) {
  const error = Object.assign(new Error(code + ": " + message2), { code });
  Error.captureStackTrace(error, generic);
  return error;
}
__name(generic, "generic");
function notSupported(x) {
  const error = Object.assign(
    new Error(x + " (B) is not supported"),
    {
      code: "MESSAGE_NOT_SUPPORTED",
      name: x
    }
  );
  Error.captureStackTrace(error, notSupported);
  return error;
}
__name(notSupported, "notSupported");

// node_modules/postgres/cf/src/types.js
var types = {
  string: {
    to: 25,
    from: null,
    // defaults to string
    serialize: /* @__PURE__ */ __name((x) => "" + x, "serialize")
  },
  number: {
    to: 0,
    from: [21, 23, 26, 700, 701],
    serialize: /* @__PURE__ */ __name((x) => "" + x, "serialize"),
    parse: /* @__PURE__ */ __name((x) => +x, "parse")
  },
  json: {
    to: 114,
    from: [114, 3802],
    serialize: /* @__PURE__ */ __name((x) => JSON.stringify(x), "serialize"),
    parse: /* @__PURE__ */ __name((x) => JSON.parse(x), "parse")
  },
  boolean: {
    to: 16,
    from: 16,
    serialize: /* @__PURE__ */ __name((x) => x === true ? "t" : "f", "serialize"),
    parse: /* @__PURE__ */ __name((x) => x === "t", "parse")
  },
  date: {
    to: 1184,
    from: [1082, 1114, 1184],
    serialize: /* @__PURE__ */ __name((x) => (x instanceof Date ? x : new Date(x)).toISOString(), "serialize"),
    parse: /* @__PURE__ */ __name((x) => new Date(x), "parse")
  },
  bytea: {
    to: 17,
    from: 17,
    serialize: /* @__PURE__ */ __name((x) => "\\x" + Buffer3.from(x).toString("hex"), "serialize"),
    parse: /* @__PURE__ */ __name((x) => Buffer3.from(x.slice(2), "hex"), "parse")
  }
};
var NotTagged = class {
  static {
    __name(this, "NotTagged");
  }
  then() {
    notTagged();
  }
  catch() {
    notTagged();
  }
  finally() {
    notTagged();
  }
};
var Identifier = class extends NotTagged {
  static {
    __name(this, "Identifier");
  }
  constructor(value) {
    super();
    this.value = escapeIdentifier(value);
  }
};
var Parameter = class extends NotTagged {
  static {
    __name(this, "Parameter");
  }
  constructor(value, type, array) {
    super();
    this.value = value;
    this.type = type;
    this.array = array;
  }
};
var Builder = class extends NotTagged {
  static {
    __name(this, "Builder");
  }
  constructor(first, rest) {
    super();
    this.first = first;
    this.rest = rest;
  }
  build(before, parameters, types2, options) {
    const keyword = builders.map(([x, fn]) => ({ fn, i: before.search(x) })).sort((a, b2) => a.i - b2.i).pop();
    return keyword.i === -1 ? escapeIdentifiers(this.first, options) : keyword.fn(this.first, this.rest, parameters, types2, options);
  }
};
function handleValue(x, parameters, types2, options) {
  let value = x instanceof Parameter ? x.value : x;
  if (value === void 0) {
    x instanceof Parameter ? x.value = options.transform.undefined : value = x = options.transform.undefined;
    if (value === void 0)
      throw Errors.generic("UNDEFINED_VALUE", "Undefined values are not allowed");
  }
  return "$" + types2.push(
    x instanceof Parameter ? (parameters.push(x.value), x.array ? x.array[x.type || inferType(x.value)] || x.type || firstIsString(x.value) : x.type) : (parameters.push(x), inferType(x))
  );
}
__name(handleValue, "handleValue");
var defaultHandlers = typeHandlers(types);
function stringify(q, string, value, parameters, types2, options) {
  for (let i = 1; i < q.strings.length; i++) {
    string += stringifyValue(string, value, parameters, types2, options) + q.strings[i];
    value = q.args[i];
  }
  return string;
}
__name(stringify, "stringify");
function stringifyValue(string, value, parameters, types2, o) {
  return value instanceof Builder ? value.build(string, parameters, types2, o) : value instanceof Query ? fragment(value, parameters, types2, o) : value instanceof Identifier ? value.value : value && value[0] instanceof Query ? value.reduce((acc, x) => acc + " " + fragment(x, parameters, types2, o), "") : handleValue(value, parameters, types2, o);
}
__name(stringifyValue, "stringifyValue");
function fragment(q, parameters, types2, options) {
  q.fragment = true;
  return stringify(q, q.strings[0], q.args[0], parameters, types2, options);
}
__name(fragment, "fragment");
function valuesBuilder(first, parameters, types2, columns, options) {
  return first.map(
    (row) => "(" + columns.map(
      (column) => stringifyValue("values", row[column], parameters, types2, options)
    ).join(",") + ")"
  ).join(",");
}
__name(valuesBuilder, "valuesBuilder");
function values(first, rest, parameters, types2, options) {
  const multi = Array.isArray(first[0]);
  const columns = rest.length ? rest.flat() : Object.keys(multi ? first[0] : first);
  return valuesBuilder(multi ? first : [first], parameters, types2, columns, options);
}
__name(values, "values");
function select(first, rest, parameters, types2, options) {
  typeof first === "string" && (first = [first].concat(rest));
  if (Array.isArray(first))
    return escapeIdentifiers(first, options);
  let value;
  const columns = rest.length ? rest.flat() : Object.keys(first);
  return columns.map((x) => {
    value = first[x];
    return (value instanceof Query ? fragment(value, parameters, types2, options) : value instanceof Identifier ? value.value : handleValue(value, parameters, types2, options)) + " as " + escapeIdentifier(options.transform.column.to ? options.transform.column.to(x) : x);
  }).join(",");
}
__name(select, "select");
var builders = Object.entries({
  values,
  in: /* @__PURE__ */ __name((...xs) => {
    const x = values(...xs);
    return x === "()" ? "(null)" : x;
  }, "in"),
  select,
  as: select,
  returning: select,
  "\\(": select,
  update(first, rest, parameters, types2, options) {
    return (rest.length ? rest.flat() : Object.keys(first)).map(
      (x) => escapeIdentifier(options.transform.column.to ? options.transform.column.to(x) : x) + "=" + stringifyValue("values", first[x], parameters, types2, options)
    );
  },
  insert(first, rest, parameters, types2, options) {
    const columns = rest.length ? rest.flat() : Object.keys(Array.isArray(first) ? first[0] : first);
    return "(" + escapeIdentifiers(columns, options) + ")values" + valuesBuilder(Array.isArray(first) ? first : [first], parameters, types2, columns, options);
  }
}).map(([x, fn]) => [new RegExp("((?:^|[\\s(])" + x + "(?:$|[\\s(]))(?![\\s\\S]*\\1)", "i"), fn]);
function notTagged() {
  throw Errors.generic("NOT_TAGGED_CALL", "Query not called as a tagged template literal");
}
__name(notTagged, "notTagged");
var serializers = defaultHandlers.serializers;
var parsers = defaultHandlers.parsers;
function firstIsString(x) {
  if (Array.isArray(x))
    return firstIsString(x[0]);
  return typeof x === "string" ? 1009 : 0;
}
__name(firstIsString, "firstIsString");
var mergeUserTypes = /* @__PURE__ */ __name(function(types2) {
  const user = typeHandlers(types2 || {});
  return {
    serializers: Object.assign({}, serializers, user.serializers),
    parsers: Object.assign({}, parsers, user.parsers)
  };
}, "mergeUserTypes");
function typeHandlers(types2) {
  return Object.keys(types2).reduce((acc, k) => {
    types2[k].from && [].concat(types2[k].from).forEach((x) => acc.parsers[x] = types2[k].parse);
    if (types2[k].serialize) {
      acc.serializers[types2[k].to] = types2[k].serialize;
      types2[k].from && [].concat(types2[k].from).forEach((x) => acc.serializers[x] = types2[k].serialize);
    }
    return acc;
  }, { parsers: {}, serializers: {} });
}
__name(typeHandlers, "typeHandlers");
function escapeIdentifiers(xs, { transform: { column } }) {
  return xs.map((x) => escapeIdentifier(column.to ? column.to(x) : x)).join(",");
}
__name(escapeIdentifiers, "escapeIdentifiers");
var escapeIdentifier = /* @__PURE__ */ __name(function escape(str) {
  return '"' + str.replace(/"/g, '""').replace(/\./g, '"."') + '"';
}, "escape");
var inferType = /* @__PURE__ */ __name(function inferType2(x) {
  return x instanceof Parameter ? x.type : x instanceof Date ? 1184 : x instanceof Uint8Array ? 17 : x === true || x === false ? 16 : typeof x === "bigint" ? 20 : Array.isArray(x) ? inferType2(x[0]) : 0;
}, "inferType");
var escapeBackslash = /\\/g;
var escapeQuote = /"/g;
function arrayEscape(x) {
  return x.replace(escapeBackslash, "\\\\").replace(escapeQuote, '\\"');
}
__name(arrayEscape, "arrayEscape");
var arraySerializer = /* @__PURE__ */ __name(function arraySerializer2(xs, serializer, options, typarray) {
  if (Array.isArray(xs) === false)
    return xs;
  if (!xs.length)
    return "{}";
  const first = xs[0];
  const delimiter = typarray === 1020 ? ";" : ",";
  if (Array.isArray(first) && !first.type)
    return "{" + xs.map((x) => arraySerializer2(x, serializer, options, typarray)).join(delimiter) + "}";
  return "{" + xs.map((x) => {
    if (x === void 0) {
      x = options.transform.undefined;
      if (x === void 0)
        throw Errors.generic("UNDEFINED_VALUE", "Undefined values are not allowed");
    }
    return x === null ? "null" : '"' + arrayEscape(serializer ? serializer(x.type ? x.value : x) : "" + x) + '"';
  }).join(delimiter) + "}";
}, "arraySerializer");
var arrayParserState = {
  i: 0,
  char: null,
  str: "",
  quoted: false,
  last: 0
};
var arrayParser = /* @__PURE__ */ __name(function arrayParser2(x, parser, typarray) {
  arrayParserState.i = arrayParserState.last = 0;
  return arrayParserLoop(arrayParserState, x, parser, typarray);
}, "arrayParser");
function arrayParserLoop(s, x, parser, typarray) {
  const xs = [];
  const delimiter = typarray === 1020 ? ";" : ",";
  for (; s.i < x.length; s.i++) {
    s.char = x[s.i];
    if (s.quoted) {
      if (s.char === "\\") {
        s.str += x[++s.i];
      } else if (s.char === '"') {
        xs.push(parser ? parser(s.str) : s.str);
        s.str = "";
        s.quoted = x[s.i + 1] === '"';
        s.last = s.i + 2;
      } else {
        s.str += s.char;
      }
    } else if (s.char === '"') {
      s.quoted = true;
    } else if (s.char === "{") {
      s.last = ++s.i;
      xs.push(arrayParserLoop(s, x, parser, typarray));
    } else if (s.char === "}") {
      s.quoted = false;
      s.last < s.i && xs.push(parser ? parser(x.slice(s.last, s.i)) : x.slice(s.last, s.i));
      s.last = s.i + 1;
      break;
    } else if (s.char === delimiter && s.p !== "}" && s.p !== '"') {
      xs.push(parser ? parser(x.slice(s.last, s.i)) : x.slice(s.last, s.i));
      s.last = s.i + 1;
    }
    s.p = s.char;
  }
  s.last < s.i && xs.push(parser ? parser(x.slice(s.last, s.i + 1)) : x.slice(s.last, s.i + 1));
  return xs;
}
__name(arrayParserLoop, "arrayParserLoop");
var toCamel = /* @__PURE__ */ __name((x) => {
  let str = x[0];
  for (let i = 1; i < x.length; i++)
    str += x[i] === "_" ? x[++i].toUpperCase() : x[i];
  return str;
}, "toCamel");
var toPascal = /* @__PURE__ */ __name((x) => {
  let str = x[0].toUpperCase();
  for (let i = 1; i < x.length; i++)
    str += x[i] === "_" ? x[++i].toUpperCase() : x[i];
  return str;
}, "toPascal");
var toKebab = /* @__PURE__ */ __name((x) => x.replace(/_/g, "-"), "toKebab");
var fromCamel = /* @__PURE__ */ __name((x) => x.replace(/([A-Z])/g, "_$1").toLowerCase(), "fromCamel");
var fromPascal = /* @__PURE__ */ __name((x) => (x.slice(0, 1) + x.slice(1).replace(/([A-Z])/g, "_$1")).toLowerCase(), "fromPascal");
var fromKebab = /* @__PURE__ */ __name((x) => x.replace(/-/g, "_"), "fromKebab");
function createJsonTransform(fn) {
  return /* @__PURE__ */ __name(function jsonTransform(x, column) {
    return typeof x === "object" && x !== null && (column.type === 114 || column.type === 3802) ? Array.isArray(x) ? x.map((x2) => jsonTransform(x2, column)) : Object.entries(x).reduce((acc, [k, v]) => Object.assign(acc, { [fn(k)]: jsonTransform(v, column) }), {}) : x;
  }, "jsonTransform");
}
__name(createJsonTransform, "createJsonTransform");
toCamel.column = { from: toCamel };
toCamel.value = { from: createJsonTransform(toCamel) };
fromCamel.column = { to: fromCamel };
var camel = { ...toCamel };
camel.column.to = fromCamel;
toPascal.column = { from: toPascal };
toPascal.value = { from: createJsonTransform(toPascal) };
fromPascal.column = { to: fromPascal };
var pascal = { ...toPascal };
pascal.column.to = fromPascal;
toKebab.column = { from: toKebab };
toKebab.value = { from: createJsonTransform(toKebab) };
fromKebab.column = { to: fromKebab };
var kebab = { ...toKebab };
kebab.column.to = fromKebab;

// node_modules/postgres/cf/src/connection.js
import { Buffer as Buffer5 } from "node:buffer";
import Stream from "node:stream";

// node_modules/postgres/cf/src/result.js
var Result = class extends Array {
  static {
    __name(this, "Result");
  }
  constructor() {
    super();
    Object.defineProperties(this, {
      count: { value: null, writable: true },
      state: { value: null, writable: true },
      command: { value: null, writable: true },
      columns: { value: null, writable: true },
      statement: { value: null, writable: true }
    });
  }
  static get [Symbol.species]() {
    return Array;
  }
};

// node_modules/postgres/cf/src/queue.js
var queue_default = Queue;
function Queue(initial = []) {
  let xs = initial.slice();
  let index = 0;
  return {
    get length() {
      return xs.length - index;
    },
    remove: /* @__PURE__ */ __name((x) => {
      const index2 = xs.indexOf(x);
      return index2 === -1 ? null : (xs.splice(index2, 1), x);
    }, "remove"),
    push: /* @__PURE__ */ __name((x) => (xs.push(x), x), "push"),
    shift: /* @__PURE__ */ __name(() => {
      const out = xs[index++];
      if (index === xs.length) {
        index = 0;
        xs = [];
      } else {
        xs[index - 1] = void 0;
      }
      return out;
    }, "shift")
  };
}
__name(Queue, "Queue");

// node_modules/postgres/cf/src/bytes.js
import { Buffer as Buffer4 } from "node:buffer";
var size = 256;
var buffer = Buffer4.allocUnsafe(size);
var messages = "BCcDdEFfHPpQSX".split("").reduce((acc, x) => {
  const v = x.charCodeAt(0);
  acc[x] = () => {
    buffer[0] = v;
    b.i = 5;
    return b;
  };
  return acc;
}, {});
var b = Object.assign(reset, messages, {
  N: String.fromCharCode(0),
  i: 0,
  inc(x) {
    b.i += x;
    return b;
  },
  str(x) {
    const length = Buffer4.byteLength(x);
    fit(length);
    b.i += buffer.write(x, b.i, length, "utf8");
    return b;
  },
  i16(x) {
    fit(2);
    buffer.writeUInt16BE(x, b.i);
    b.i += 2;
    return b;
  },
  i32(x, i) {
    if (i || i === 0) {
      buffer.writeUInt32BE(x, i);
      return b;
    }
    fit(4);
    buffer.writeUInt32BE(x, b.i);
    b.i += 4;
    return b;
  },
  z(x) {
    fit(x);
    buffer.fill(0, b.i, b.i + x);
    b.i += x;
    return b;
  },
  raw(x) {
    buffer = Buffer4.concat([buffer.subarray(0, b.i), x]);
    b.i = buffer.length;
    return b;
  },
  end(at = 1) {
    buffer.writeUInt32BE(b.i - at, at);
    const out = buffer.subarray(0, b.i);
    b.i = 0;
    buffer = Buffer4.allocUnsafe(size);
    return out;
  }
});
var bytes_default = b;
function fit(x) {
  if (buffer.length - b.i < x) {
    const prev = buffer, length = prev.length;
    buffer = Buffer4.allocUnsafe(length + (length >> 1) + x);
    prev.copy(buffer);
  }
}
__name(fit, "fit");
function reset() {
  b.i = 0;
  return b;
}
__name(reset, "reset");

// node_modules/postgres/cf/src/connection.js
var connection_default = Connection;
var uid = 1;
var Sync = bytes_default().S().end();
var Flush = bytes_default().H().end();
var SSLRequest = bytes_default().i32(8).i32(80877103).end(8);
var ExecuteUnnamed = Buffer5.concat([bytes_default().E().str(bytes_default.N).i32(0).end(), Sync]);
var DescribeUnnamed = bytes_default().D().str("S").str(bytes_default.N).end();
var noop = /* @__PURE__ */ __name(() => {
}, "noop");
var retryRoutines = /* @__PURE__ */ new Set([
  "FetchPreparedStatement",
  "RevalidateCachedQuery",
  "transformAssignedExpr"
]);
var errorFields = {
  83: "severity_local",
  // S
  86: "severity",
  // V
  67: "code",
  // C
  77: "message",
  // M
  68: "detail",
  // D
  72: "hint",
  // H
  80: "position",
  // P
  112: "internal_position",
  // p
  113: "internal_query",
  // q
  87: "where",
  // W
  115: "schema_name",
  // s
  116: "table_name",
  // t
  99: "column_name",
  // c
  100: "data type_name",
  // d
  110: "constraint_name",
  // n
  70: "file",
  // F
  76: "line",
  // L
  82: "routine"
  // R
};
function Connection(options, queues = {}, { onopen = noop, onend = noop, onclose = noop } = {}) {
  const {
    sslnegotiation,
    ssl,
    max,
    user,
    host,
    port,
    database,
    parsers: parsers2,
    transform,
    onnotice,
    onnotify,
    onparameter,
    max_pipeline,
    keep_alive,
    backoff: backoff2,
    target_session_attrs
  } = options;
  const sent = queue_default(), id = uid++, backend = { pid: null, secret: null }, idleTimer = timer(end, options.idle_timeout), lifeTimer = timer(end, options.max_lifetime), connectTimer = timer(connectTimedOut, options.connect_timeout);
  let socket = null, cancelMessage, errorResponse = null, result = new Result(), incoming = Buffer5.alloc(0), needsTypes = options.fetch_types, backendParameters = {}, statements = {}, statementId = Math.random().toString(36).slice(2), statementCount = 1, closedTime = 0, remaining = 0, hostIndex = 0, retries = 0, length = 0, delay = 0, rows = 0, serverSignature = null, nextWriteTimer = null, terminated = false, incomings = null, results = null, initial = null, ending = null, stream = null, chunk = null, ended = null, nonce = null, query = null, final = null;
  const connection2 = {
    queue: queues.closed,
    idleTimer,
    connect(query2) {
      initial = query2;
      reconnect();
    },
    terminate,
    execute,
    cancel,
    end,
    count: 0,
    id
  };
  queues.closed && queues.closed.push(connection2);
  return connection2;
  async function createSocket() {
    let x;
    try {
      x = options.socket ? await Promise.resolve(options.socket(options)) : new net.Socket();
    } catch (e) {
      error(e);
      return;
    }
    x.on("error", error);
    x.on("close", closed);
    x.on("drain", drain);
    return x;
  }
  __name(createSocket, "createSocket");
  async function cancel({ pid, secret }, resolve, reject) {
    try {
      cancelMessage = bytes_default().i32(16).i32(80877102).i32(pid).i32(secret).end(16);
      await connect();
      socket.once("error", reject);
      socket.once("close", resolve);
    } catch (error2) {
      reject(error2);
    }
  }
  __name(cancel, "cancel");
  function execute(q) {
    if (terminated)
      return queryError(q, Errors.connection("CONNECTION_DESTROYED", options));
    if (stream)
      return queryError(q, Errors.generic("COPY_IN_PROGRESS", "You cannot execute queries during copy"));
    if (q.cancelled)
      return;
    let buffer2;
    try {
      build(q);
      buffer2 = toBuffer(q);
    } catch (error2) {
      query || (query = q, write(Sync));
      queryError(q, error2);
      return true;
    }
    q.state = backend;
    query ? sent.push(q) : (query = q, query.active = true);
    return write(buffer2) && !q.describeFirst && !q.cursorFn && sent.length < max_pipeline && (!q.options.onexecute || q.options.onexecute(connection2));
  }
  __name(execute, "execute");
  function toBuffer(q) {
    if (q.parameters.length >= 65534)
      throw Errors.generic("MAX_PARAMETERS_EXCEEDED", "Max number of parameters (65534) exceeded");
    return q.options.simple ? bytes_default().Q().str(q.statement.string + bytes_default.N).end() : q.describeFirst ? Buffer5.concat([describe(q), Flush]) : q.prepare ? q.prepared ? prepared(q) : Buffer5.concat([describe(q), prepared(q)]) : unnamed(q);
  }
  __name(toBuffer, "toBuffer");
  function describe(q) {
    return Buffer5.concat([
      Parse(q.statement.string, q.parameters, q.statement.types, q.statement.name),
      Describe("S", q.statement.name)
    ]);
  }
  __name(describe, "describe");
  function prepared(q) {
    return Buffer5.concat([
      Bind(q.parameters, q.statement.types, q.statement.name, q.cursorName),
      q.cursorFn ? Execute("", q.cursorRows) : ExecuteUnnamed
    ]);
  }
  __name(prepared, "prepared");
  function unnamed(q) {
    return Buffer5.concat([
      Parse(q.statement.string, q.parameters, q.statement.types),
      DescribeUnnamed,
      prepared(q)
    ]);
  }
  __name(unnamed, "unnamed");
  function build(q) {
    const parameters = [], types2 = [];
    const string = stringify(q, q.strings[0], q.args[0], parameters, types2, options);
    !q.tagged && q.args.forEach((x) => handleValue(x, parameters, types2, options));
    q.prepare = options.prepare && ("prepare" in q.options ? q.options.prepare : true);
    q.string = string;
    q.signature = q.prepare && types2 + string;
    q.onlyDescribe && delete statements[q.signature];
    q.parameters = q.parameters || parameters;
    q.prepared = q.prepare && q.signature in statements;
    q.describeFirst = q.onlyDescribe || parameters.length && !q.prepared;
    q.statement = q.prepared ? statements[q.signature] : { string, types: types2, name: q.prepare ? statementId + statementCount++ : "" };
    typeof options.debug === "function" && options.debug(id, string, parameters, types2);
  }
  __name(build, "build");
  function write(x, fn) {
    chunk = chunk ? Buffer5.concat([chunk, x]) : Buffer5.from(x);
    if (fn || chunk.length >= 1024)
      return nextWrite(fn);
    nextWriteTimer === null && (nextWriteTimer = setImmediate(nextWrite));
    return true;
  }
  __name(write, "write");
  function nextWrite(fn) {
    const x = socket.write(chunk, fn);
    nextWriteTimer !== null && clearImmediate(nextWriteTimer);
    chunk = nextWriteTimer = null;
    return x;
  }
  __name(nextWrite, "nextWrite");
  function connectTimedOut() {
    errored(Errors.connection("CONNECT_TIMEOUT", options, socket));
    socket.destroy();
  }
  __name(connectTimedOut, "connectTimedOut");
  async function secure() {
    if (sslnegotiation !== "direct") {
      write(SSLRequest);
      const canSSL = await new Promise((r) => socket.once("data", (x) => r(x[0] === 83)));
      if (!canSSL && ssl === "prefer")
        return connected();
    }
    const options2 = {
      socket,
      servername: net.isIP(socket.host) ? void 0 : socket.host
    };
    if (sslnegotiation === "direct")
      options2.ALPNProtocols = ["postgresql"];
    if (ssl === "require" || ssl === "allow" || ssl === "prefer")
      options2.rejectUnauthorized = false;
    else if (typeof ssl === "object")
      Object.assign(options2, ssl);
    socket.removeAllListeners();
    socket = tls.connect(options2);
    socket.on("secureConnect", connected);
    socket.on("error", error);
    socket.on("close", closed);
    socket.on("drain", drain);
  }
  __name(secure, "secure");
  function drain() {
    !query && onopen(connection2);
  }
  __name(drain, "drain");
  function data(x) {
    if (incomings) {
      incomings.push(x);
      remaining -= x.length;
      if (remaining > 0)
        return;
    }
    incoming = incomings ? Buffer5.concat(incomings, length - remaining) : incoming.length === 0 ? x : Buffer5.concat([incoming, x], incoming.length + x.length);
    while (incoming.length > 4) {
      length = incoming.readUInt32BE(1);
      if (length >= incoming.length) {
        remaining = length - incoming.length;
        incomings = [incoming];
        break;
      }
      try {
        handle(incoming.subarray(0, length + 1));
      } catch (e) {
        query && (query.cursorFn || query.describeFirst) && write(Sync);
        errored(e);
      }
      incoming = incoming.subarray(length + 1);
      remaining = 0;
      incomings = null;
    }
  }
  __name(data, "data");
  async function connect() {
    terminated = false;
    backendParameters = {};
    socket || (socket = await createSocket());
    if (!socket)
      return;
    connectTimer.start();
    if (options.socket)
      return ssl ? secure() : connected();
    socket.on("connect", ssl ? secure : connected);
    if (options.path)
      return socket.connect(options.path);
    socket.ssl = ssl;
    socket.connect(port[hostIndex], host[hostIndex]);
    socket.host = host[hostIndex];
    socket.port = port[hostIndex];
    hostIndex = (hostIndex + 1) % port.length;
  }
  __name(connect, "connect");
  function reconnect() {
    setTimeout(connect, closedTime ? Math.max(0, closedTime + delay - performance2.now()) : 0);
  }
  __name(reconnect, "reconnect");
  function connected() {
    try {
      statements = {};
      needsTypes = options.fetch_types;
      statementId = Math.random().toString(36).slice(2);
      statementCount = 1;
      lifeTimer.start();
      socket.on("data", data);
      keep_alive && socket.setKeepAlive && socket.setKeepAlive(true, 1e3 * keep_alive);
      const s = StartupMessage();
      write(s);
    } catch (err) {
      error(err);
    }
  }
  __name(connected, "connected");
  function error(err) {
    if (connection2.queue === queues.connecting && options.host[retries + 1])
      return;
    errored(err);
    while (sent.length)
      queryError(sent.shift(), err);
  }
  __name(error, "error");
  function errored(err) {
    stream && (stream.destroy(err), stream = null);
    query && queryError(query, err);
    initial && (queryError(initial, err), initial = null);
  }
  __name(errored, "errored");
  function queryError(query2, err) {
    if (query2.reserve)
      return query2.reject(err);
    if (!err || typeof err !== "object")
      err = new Error(err);
    "query" in err || "parameters" in err || Object.defineProperties(err, {
      stack: { value: err.stack + query2.origin.replace(/.*\n/, "\n"), enumerable: options.debug },
      query: { value: query2.string, enumerable: options.debug },
      parameters: { value: query2.parameters, enumerable: options.debug },
      args: { value: query2.args, enumerable: options.debug },
      types: { value: query2.statement && query2.statement.types, enumerable: options.debug }
    });
    query2.reject(err);
  }
  __name(queryError, "queryError");
  function end() {
    return ending || (!connection2.reserved && onend(connection2), !connection2.reserved && !initial && !query && sent.length === 0 ? (terminate(), new Promise((r) => socket && socket.readyState !== "closed" ? socket.once("close", r) : r())) : ending = new Promise((r) => ended = r));
  }
  __name(end, "end");
  function terminate() {
    terminated = true;
    if (stream || query || initial || sent.length)
      error(Errors.connection("CONNECTION_DESTROYED", options));
    clearImmediate(nextWriteTimer);
    if (socket) {
      socket.removeListener("data", data);
      socket.removeListener("connect", connected);
      socket.readyState === "open" && socket.end(bytes_default().X().end());
    }
    ended && (ended(), ending = ended = null);
  }
  __name(terminate, "terminate");
  async function closed(hadError) {
    incoming = Buffer5.alloc(0);
    remaining = 0;
    incomings = null;
    clearImmediate(nextWriteTimer);
    socket.removeListener("data", data);
    socket.removeListener("connect", connected);
    idleTimer.cancel();
    lifeTimer.cancel();
    connectTimer.cancel();
    socket.removeAllListeners();
    socket = null;
    if (initial)
      return reconnect();
    !hadError && (query || sent.length) && error(Errors.connection("CONNECTION_CLOSED", options, socket));
    closedTime = performance2.now();
    hadError && options.shared.retries++;
    delay = (typeof backoff2 === "function" ? backoff2(options.shared.retries) : backoff2) * 1e3;
    onclose(connection2, Errors.connection("CONNECTION_CLOSED", options, socket));
  }
  __name(closed, "closed");
  function handle(xs, x = xs[0]) {
    (x === 68 ? DataRow : (
      // D
      x === 100 ? CopyData : (
        // d
        x === 65 ? NotificationResponse : (
          // A
          x === 83 ? ParameterStatus : (
            // S
            x === 90 ? ReadyForQuery : (
              // Z
              x === 67 ? CommandComplete : (
                // C
                x === 50 ? BindComplete : (
                  // 2
                  x === 49 ? ParseComplete : (
                    // 1
                    x === 116 ? ParameterDescription : (
                      // t
                      x === 84 ? RowDescription : (
                        // T
                        x === 82 ? Authentication : (
                          // R
                          x === 110 ? NoData : (
                            // n
                            x === 75 ? BackendKeyData : (
                              // K
                              x === 69 ? ErrorResponse : (
                                // E
                                x === 115 ? PortalSuspended : (
                                  // s
                                  x === 51 ? CloseComplete : (
                                    // 3
                                    x === 71 ? CopyInResponse : (
                                      // G
                                      x === 78 ? NoticeResponse : (
                                        // N
                                        x === 72 ? CopyOutResponse : (
                                          // H
                                          x === 99 ? CopyDone : (
                                            // c
                                            x === 73 ? EmptyQueryResponse : (
                                              // I
                                              x === 86 ? FunctionCallResponse : (
                                                // V
                                                x === 118 ? NegotiateProtocolVersion : (
                                                  // v
                                                  x === 87 ? CopyBothResponse : (
                                                    // W
                                                    /* c8 ignore next */
                                                    UnknownMessage
                                                  )
                                                )
                                              )
                                            )
                                          )
                                        )
                                      )
                                    )
                                  )
                                )
                              )
                            )
                          )
                        )
                      )
                    )
                  )
                )
              )
            )
          )
        )
      )
    ))(xs);
  }
  __name(handle, "handle");
  function DataRow(x) {
    let index = 7;
    let length2;
    let column;
    let value;
    const row = query.isRaw ? new Array(query.statement.columns.length) : {};
    for (let i = 0; i < query.statement.columns.length; i++) {
      column = query.statement.columns[i];
      length2 = x.readInt32BE(index);
      index += 4;
      value = length2 === -1 ? null : query.isRaw === true ? x.subarray(index, index += length2) : column.parser === void 0 ? x.toString("utf8", index, index += length2) : column.parser.array === true ? column.parser(x.toString("utf8", index + 1, index += length2)) : column.parser(x.toString("utf8", index, index += length2));
      query.isRaw ? row[i] = query.isRaw === true ? value : transform.value.from ? transform.value.from(value, column) : value : row[column.name] = transform.value.from ? transform.value.from(value, column) : value;
    }
    query.forEachFn ? query.forEachFn(transform.row.from ? transform.row.from(row) : row, result) : result[rows++] = transform.row.from ? transform.row.from(row) : row;
  }
  __name(DataRow, "DataRow");
  function ParameterStatus(x) {
    const [k, v] = x.toString("utf8", 5, x.length - 1).split(bytes_default.N);
    backendParameters[k] = v;
    if (options.parameters[k] !== v) {
      options.parameters[k] = v;
      onparameter && onparameter(k, v);
    }
  }
  __name(ParameterStatus, "ParameterStatus");
  function ReadyForQuery(x) {
    if (query) {
      if (errorResponse) {
        query.retried ? errored(query.retried) : query.prepared && retryRoutines.has(errorResponse.routine) ? retry(query, errorResponse) : errored(errorResponse);
      } else {
        query.resolve(results || result);
      }
    } else if (errorResponse) {
      errored(errorResponse);
    }
    query = results = errorResponse = null;
    result = new Result();
    connectTimer.cancel();
    if (initial) {
      if (target_session_attrs) {
        if (!backendParameters.in_hot_standby || !backendParameters.default_transaction_read_only)
          return fetchState();
        else if (tryNext(target_session_attrs, backendParameters))
          return terminate();
      }
      if (needsTypes) {
        initial.reserve && (initial = null);
        return fetchArrayTypes();
      }
      initial && !initial.reserve && execute(initial);
      options.shared.retries = retries = 0;
      initial = null;
      return;
    }
    while (sent.length && (query = sent.shift()) && (query.active = true, query.cancelled))
      Connection(options).cancel(query.state, query.cancelled.resolve, query.cancelled.reject);
    if (query)
      return;
    connection2.reserved ? !connection2.reserved.release && x[5] === 73 ? ending ? terminate() : (connection2.reserved = null, onopen(connection2)) : connection2.reserved() : ending ? terminate() : onopen(connection2);
  }
  __name(ReadyForQuery, "ReadyForQuery");
  function CommandComplete(x) {
    rows = 0;
    for (let i = x.length - 1; i > 0; i--) {
      if (x[i] === 32 && x[i + 1] < 58 && result.count === null)
        result.count = +x.toString("utf8", i + 1, x.length - 1);
      if (x[i - 1] >= 65) {
        result.command = x.toString("utf8", 5, i);
        result.state = backend;
        break;
      }
    }
    final && (final(), final = null);
    if (result.command === "BEGIN" && max !== 1 && !connection2.reserved)
      return errored(Errors.generic("UNSAFE_TRANSACTION", "Only use sql.begin, sql.reserved or max: 1"));
    if (query.options.simple)
      return BindComplete();
    if (query.cursorFn) {
      result.count && query.cursorFn(result);
      write(Sync);
    }
  }
  __name(CommandComplete, "CommandComplete");
  function ParseComplete() {
    query.parsing = false;
  }
  __name(ParseComplete, "ParseComplete");
  function BindComplete() {
    !result.statement && (result.statement = query.statement);
    result.columns = query.statement.columns;
  }
  __name(BindComplete, "BindComplete");
  function ParameterDescription(x) {
    const length2 = x.readUInt16BE(5);
    for (let i = 0; i < length2; ++i)
      !query.statement.types[i] && (query.statement.types[i] = x.readUInt32BE(7 + i * 4));
    query.prepare && (statements[query.signature] = query.statement);
    query.describeFirst && !query.onlyDescribe && (write(prepared(query)), query.describeFirst = false);
  }
  __name(ParameterDescription, "ParameterDescription");
  function RowDescription(x) {
    if (result.command) {
      results = results || [result];
      results.push(result = new Result());
      result.count = null;
      query.statement.columns = null;
    }
    const length2 = x.readUInt16BE(5);
    let index = 7;
    let start;
    query.statement.columns = Array(length2);
    for (let i = 0; i < length2; ++i) {
      start = index;
      while (x[index++] !== 0) ;
      const table2 = x.readUInt32BE(index);
      const number = x.readUInt16BE(index + 4);
      const type = x.readUInt32BE(index + 6);
      query.statement.columns[i] = {
        name: transform.column.from ? transform.column.from(x.toString("utf8", start, index - 1)) : x.toString("utf8", start, index - 1),
        parser: parsers2[type],
        table: table2,
        number,
        type
      };
      index += 18;
    }
    result.statement = query.statement;
    if (query.onlyDescribe)
      return query.resolve(query.statement), write(Sync);
  }
  __name(RowDescription, "RowDescription");
  async function Authentication(x, type = x.readUInt32BE(5)) {
    (type === 3 ? AuthenticationCleartextPassword : type === 5 ? AuthenticationMD5Password : type === 10 ? SASL : type === 11 ? SASLContinue : type === 12 ? SASLFinal : type !== 0 ? UnknownAuth : noop)(x, type);
  }
  __name(Authentication, "Authentication");
  async function AuthenticationCleartextPassword() {
    const payload = await Pass();
    write(
      bytes_default().p().str(payload).z(1).end()
    );
  }
  __name(AuthenticationCleartextPassword, "AuthenticationCleartextPassword");
  async function AuthenticationMD5Password(x) {
    const payload = "md5" + await md5(
      Buffer5.concat([
        Buffer5.from(await md5(await Pass() + user)),
        x.subarray(9)
      ])
    );
    write(
      bytes_default().p().str(payload).z(1).end()
    );
  }
  __name(AuthenticationMD5Password, "AuthenticationMD5Password");
  async function SASL() {
    nonce = (await crypto2.randomBytes(18)).toString("base64");
    bytes_default().p().str("SCRAM-SHA-256" + bytes_default.N);
    const i = bytes_default.i;
    write(bytes_default.inc(4).str("n,,n=*,r=" + nonce).i32(bytes_default.i - i - 4, i).end());
  }
  __name(SASL, "SASL");
  async function SASLContinue(x) {
    const res = x.toString("utf8", 9).split(",").reduce((acc, x2) => (acc[x2[0]] = x2.slice(2), acc), {});
    const saltedPassword = await crypto2.pbkdf2Sync(
      await Pass(),
      Buffer5.from(res.s, "base64"),
      parseInt(res.i),
      32,
      "sha256"
    );
    const clientKey = await hmac2(saltedPassword, "Client Key");
    const auth = "n=*,r=" + nonce + ",r=" + res.r + ",s=" + res.s + ",i=" + res.i + ",c=biws,r=" + res.r;
    serverSignature = (await hmac2(await hmac2(saltedPassword, "Server Key"), auth)).toString("base64");
    const payload = "c=biws,r=" + res.r + ",p=" + xor(
      clientKey,
      Buffer5.from(await hmac2(await sha2562(clientKey), auth))
    ).toString("base64");
    write(
      bytes_default().p().str(payload).end()
    );
  }
  __name(SASLContinue, "SASLContinue");
  function SASLFinal(x) {
    if (x.toString("utf8", 9).split(bytes_default.N, 1)[0].slice(2) === serverSignature)
      return;
    errored(Errors.generic("SASL_SIGNATURE_MISMATCH", "The server did not return the correct signature"));
    socket.destroy();
  }
  __name(SASLFinal, "SASLFinal");
  function Pass() {
    return Promise.resolve(
      typeof options.pass === "function" ? options.pass() : options.pass
    );
  }
  __name(Pass, "Pass");
  function NoData() {
    result.statement = query.statement;
    result.statement.columns = [];
    if (query.onlyDescribe)
      return query.resolve(query.statement), write(Sync);
  }
  __name(NoData, "NoData");
  function BackendKeyData(x) {
    backend.pid = x.readUInt32BE(5);
    backend.secret = x.readUInt32BE(9);
  }
  __name(BackendKeyData, "BackendKeyData");
  async function fetchArrayTypes() {
    needsTypes = false;
    const types2 = await new Query([`
      select b.oid, b.typarray
      from pg_catalog.pg_type a
      left join pg_catalog.pg_type b on b.oid = a.typelem
      where a.typcategory = 'A'
      group by b.oid, b.typarray
      order by b.oid
    `], [], execute);
    types2.forEach(({ oid, typarray }) => addArrayType(oid, typarray));
  }
  __name(fetchArrayTypes, "fetchArrayTypes");
  function addArrayType(oid, typarray) {
    if (!!options.parsers[typarray] && !!options.serializers[typarray]) return;
    const parser = options.parsers[oid];
    options.shared.typeArrayMap[oid] = typarray;
    options.parsers[typarray] = (xs) => arrayParser(xs, parser, typarray);
    options.parsers[typarray].array = true;
    options.serializers[typarray] = (xs) => arraySerializer(xs, options.serializers[oid], options, typarray);
  }
  __name(addArrayType, "addArrayType");
  function tryNext(x, xs) {
    return x === "read-write" && xs.default_transaction_read_only === "on" || x === "read-only" && xs.default_transaction_read_only === "off" || x === "primary" && xs.in_hot_standby === "on" || x === "standby" && xs.in_hot_standby === "off" || x === "prefer-standby" && xs.in_hot_standby === "off" && options.host[retries];
  }
  __name(tryNext, "tryNext");
  function fetchState() {
    const query2 = new Query([`
      show transaction_read_only;
      select pg_catalog.pg_is_in_recovery()
    `], [], execute, null, { simple: true });
    query2.resolve = ([[a], [b2]]) => {
      backendParameters.default_transaction_read_only = a.transaction_read_only;
      backendParameters.in_hot_standby = b2.pg_is_in_recovery ? "on" : "off";
    };
    query2.execute();
  }
  __name(fetchState, "fetchState");
  function ErrorResponse(x) {
    if (query) {
      (query.cursorFn || query.describeFirst) && write(Sync);
      errorResponse = Errors.postgres(parseError(x));
    } else {
      errored(Errors.postgres(parseError(x)));
    }
  }
  __name(ErrorResponse, "ErrorResponse");
  function retry(q, error2) {
    delete statements[q.signature];
    q.retried = error2;
    execute(q);
  }
  __name(retry, "retry");
  function NotificationResponse(x) {
    if (!onnotify)
      return;
    let index = 9;
    while (x[index++] !== 0) ;
    onnotify(
      x.toString("utf8", 9, index - 1),
      x.toString("utf8", index, x.length - 1)
    );
  }
  __name(NotificationResponse, "NotificationResponse");
  async function PortalSuspended() {
    try {
      const x = await Promise.resolve(query.cursorFn(result));
      rows = 0;
      x === CLOSE ? write(Close(query.portal)) : (result = new Result(), write(Execute("", query.cursorRows)));
    } catch (err) {
      write(Sync);
      query.reject(err);
    }
  }
  __name(PortalSuspended, "PortalSuspended");
  function CloseComplete() {
    result.count && query.cursorFn(result);
    query.resolve(result);
  }
  __name(CloseComplete, "CloseComplete");
  function CopyInResponse() {
    stream = new Stream.Writable({
      autoDestroy: true,
      write(chunk2, encoding, callback) {
        socket.write(bytes_default().d().raw(chunk2).end(), callback);
      },
      destroy(error2, callback) {
        callback(error2);
        socket.write(bytes_default().f().str(error2 + bytes_default.N).end());
        stream = null;
      },
      final(callback) {
        socket.write(bytes_default().c().end());
        final = callback;
        stream = null;
      }
    });
    query.resolve(stream);
  }
  __name(CopyInResponse, "CopyInResponse");
  function CopyOutResponse() {
    stream = new Stream.Readable({
      read() {
        socket.resume();
      }
    });
    query.resolve(stream);
  }
  __name(CopyOutResponse, "CopyOutResponse");
  function CopyBothResponse() {
    stream = new Stream.Duplex({
      autoDestroy: true,
      read() {
        socket.resume();
      },
      /* c8 ignore next 11 */
      write(chunk2, encoding, callback) {
        socket.write(bytes_default().d().raw(chunk2).end(), callback);
      },
      destroy(error2, callback) {
        callback(error2);
        socket.write(bytes_default().f().str(error2 + bytes_default.N).end());
        stream = null;
      },
      final(callback) {
        socket.write(bytes_default().c().end());
        final = callback;
      }
    });
    query.resolve(stream);
  }
  __name(CopyBothResponse, "CopyBothResponse");
  function CopyData(x) {
    stream && (stream.push(x.subarray(5)) || socket.pause());
  }
  __name(CopyData, "CopyData");
  function CopyDone() {
    stream && stream.push(null);
    stream = null;
  }
  __name(CopyDone, "CopyDone");
  function NoticeResponse(x) {
    onnotice ? onnotice(parseError(x)) : console.log(parseError(x));
  }
  __name(NoticeResponse, "NoticeResponse");
  function EmptyQueryResponse() {
  }
  __name(EmptyQueryResponse, "EmptyQueryResponse");
  function FunctionCallResponse() {
    errored(Errors.notSupported("FunctionCallResponse"));
  }
  __name(FunctionCallResponse, "FunctionCallResponse");
  function NegotiateProtocolVersion() {
    errored(Errors.notSupported("NegotiateProtocolVersion"));
  }
  __name(NegotiateProtocolVersion, "NegotiateProtocolVersion");
  function UnknownMessage(x) {
    console.error("Postgres.js : Unknown Message:", x[0]);
  }
  __name(UnknownMessage, "UnknownMessage");
  function UnknownAuth(x, type) {
    console.error("Postgres.js : Unknown Auth:", type);
  }
  __name(UnknownAuth, "UnknownAuth");
  function Bind(parameters, types2, statement = "", portal = "") {
    let prev, type;
    bytes_default().B().str(portal + bytes_default.N).str(statement + bytes_default.N).i16(0).i16(parameters.length);
    parameters.forEach((x, i) => {
      if (x === null)
        return bytes_default.i32(4294967295);
      type = types2[i];
      parameters[i] = x = type in options.serializers ? options.serializers[type](x) : "" + x;
      prev = bytes_default.i;
      bytes_default.inc(4).str(x).i32(bytes_default.i - prev - 4, prev);
    });
    bytes_default.i16(0);
    return bytes_default.end();
  }
  __name(Bind, "Bind");
  function Parse(str, parameters, types2, name = "") {
    bytes_default().P().str(name + bytes_default.N).str(str + bytes_default.N).i16(parameters.length);
    parameters.forEach((x, i) => bytes_default.i32(types2[i] || 0));
    return bytes_default.end();
  }
  __name(Parse, "Parse");
  function Describe(x, name = "") {
    return bytes_default().D().str(x).str(name + bytes_default.N).end();
  }
  __name(Describe, "Describe");
  function Execute(portal = "", rows2 = 0) {
    return Buffer5.concat([
      bytes_default().E().str(portal + bytes_default.N).i32(rows2).end(),
      Flush
    ]);
  }
  __name(Execute, "Execute");
  function Close(portal = "") {
    return Buffer5.concat([
      bytes_default().C().str("P").str(portal + bytes_default.N).end(),
      bytes_default().S().end()
    ]);
  }
  __name(Close, "Close");
  function StartupMessage() {
    return cancelMessage || bytes_default().inc(4).i16(3).z(2).str(
      Object.entries(Object.assign(
        {
          user,
          database,
          client_encoding: "UTF8"
        },
        options.connection
      )).filter(([, v]) => v).map(([k, v]) => k + bytes_default.N + v).join(bytes_default.N)
    ).z(2).end(0);
  }
  __name(StartupMessage, "StartupMessage");
}
__name(Connection, "Connection");
function parseError(x) {
  const error = {};
  let start = 5;
  for (let i = 5; i < x.length - 1; i++) {
    if (x[i] === 0) {
      error[errorFields[x[start]]] = x.toString("utf8", start + 1, i);
      start = i + 1;
    }
  }
  return error;
}
__name(parseError, "parseError");
function md5(x) {
  return crypto2.createHash("md5").update(x).digest("hex");
}
__name(md5, "md5");
function hmac2(key, x) {
  return crypto2.createHmac("sha256", key).update(x).digest();
}
__name(hmac2, "hmac");
function sha2562(x) {
  return crypto2.createHash("sha256").update(x).digest();
}
__name(sha2562, "sha256");
function xor(a, b2) {
  const length = Math.max(a.length, b2.length);
  const buffer2 = Buffer5.allocUnsafe(length);
  for (let i = 0; i < length; i++)
    buffer2[i] = a[i] ^ b2[i];
  return buffer2;
}
__name(xor, "xor");
function timer(fn, seconds) {
  seconds = typeof seconds === "function" ? seconds() : seconds;
  if (!seconds)
    return { cancel: noop, start: noop };
  let timer2;
  return {
    cancel() {
      timer2 && (clearTimeout(timer2), timer2 = null);
    },
    start() {
      timer2 && clearTimeout(timer2);
      timer2 = setTimeout(done, seconds * 1e3, arguments);
    }
  };
  function done(args) {
    fn.apply(null, args);
    timer2 = null;
  }
  __name(done, "done");
}
__name(timer, "timer");

// node_modules/postgres/cf/src/subscribe.js
import { Buffer as Buffer6 } from "node:buffer";
var noop2 = /* @__PURE__ */ __name(() => {
}, "noop");
function Subscribe(postgres2, options) {
  const subscribers = /* @__PURE__ */ new Map(), slot = "postgresjs_" + Math.random().toString(36).slice(2), state = {};
  let connection2, stream, ended = false;
  const sql = subscribe.sql = postgres2({
    ...options,
    transform: { column: {}, value: {}, row: {} },
    max: 1,
    fetch_types: false,
    idle_timeout: null,
    max_lifetime: null,
    connection: {
      ...options.connection,
      replication: "database"
    },
    onclose: /* @__PURE__ */ __name(async function() {
      if (ended)
        return;
      stream = null;
      state.pid = state.secret = void 0;
      connected(await init(sql, slot, options.publications));
      subscribers.forEach((event) => event.forEach(({ onsubscribe }) => onsubscribe()));
    }, "onclose"),
    no_subscribe: true
  });
  const end = sql.end, close = sql.close;
  sql.end = async () => {
    ended = true;
    stream && await new Promise((r) => (stream.once("close", r), stream.end()));
    return end();
  };
  sql.close = async () => {
    stream && await new Promise((r) => (stream.once("close", r), stream.end()));
    return close();
  };
  return subscribe;
  async function subscribe(event, fn, onsubscribe = noop2, onerror = noop2) {
    event = parseEvent(event);
    if (!connection2)
      connection2 = init(sql, slot, options.publications);
    const subscriber = { fn, onsubscribe };
    const fns = subscribers.has(event) ? subscribers.get(event).add(subscriber) : subscribers.set(event, /* @__PURE__ */ new Set([subscriber])).get(event);
    const unsubscribe = /* @__PURE__ */ __name(() => {
      fns.delete(subscriber);
      fns.size === 0 && subscribers.delete(event);
    }, "unsubscribe");
    return connection2.then((x) => {
      connected(x);
      onsubscribe();
      stream && stream.on("error", onerror);
      return { unsubscribe, state, sql };
    });
  }
  __name(subscribe, "subscribe");
  function connected(x) {
    stream = x.stream;
    state.pid = x.state.pid;
    state.secret = x.state.secret;
  }
  __name(connected, "connected");
  async function init(sql2, slot2, publications) {
    if (!publications)
      throw new Error("Missing publication names");
    const xs = await sql2.unsafe(
      `CREATE_REPLICATION_SLOT ${slot2} TEMPORARY LOGICAL pgoutput NOEXPORT_SNAPSHOT`
    );
    const [x] = xs;
    const stream2 = await sql2.unsafe(
      `START_REPLICATION SLOT ${slot2} LOGICAL ${x.consistent_point} (proto_version '1', publication_names '${publications}')`
    ).writable();
    const state2 = {
      lsn: Buffer6.concat(x.consistent_point.split("/").map((x2) => Buffer6.from(("00000000" + x2).slice(-8), "hex")))
    };
    stream2.on("data", data);
    stream2.on("error", error);
    stream2.on("close", sql2.close);
    return { stream: stream2, state: xs.state };
    function error(e) {
      console.error("Unexpected error during logical streaming - reconnecting", e);
    }
    __name(error, "error");
    function data(x2) {
      if (x2[0] === 119) {
        parse(x2.subarray(25), state2, sql2.options.parsers, handle, options.transform);
      } else if (x2[0] === 107 && x2[17]) {
        state2.lsn = x2.subarray(1, 9);
        pong();
      }
    }
    __name(data, "data");
    function handle(a, b2) {
      const path = b2.relation.schema + "." + b2.relation.table;
      call("*", a, b2);
      call("*:" + path, a, b2);
      b2.relation.keys.length && call("*:" + path + "=" + b2.relation.keys.map((x2) => a[x2.name]), a, b2);
      call(b2.command, a, b2);
      call(b2.command + ":" + path, a, b2);
      b2.relation.keys.length && call(b2.command + ":" + path + "=" + b2.relation.keys.map((x2) => a[x2.name]), a, b2);
    }
    __name(handle, "handle");
    function pong() {
      const x2 = Buffer6.alloc(34);
      x2[0] = "r".charCodeAt(0);
      x2.fill(state2.lsn, 1);
      x2.writeBigInt64BE(BigInt(Date.now() - Date.UTC(2e3, 0, 1)) * BigInt(1e3), 25);
      stream2.write(x2);
    }
    __name(pong, "pong");
  }
  __name(init, "init");
  function call(x, a, b2) {
    subscribers.has(x) && subscribers.get(x).forEach(({ fn }) => fn(a, b2, x));
  }
  __name(call, "call");
}
__name(Subscribe, "Subscribe");
function Time(x) {
  return new Date(Date.UTC(2e3, 0, 1) + Number(x / BigInt(1e3)));
}
__name(Time, "Time");
function parse(x, state, parsers2, handle, transform) {
  const char = /* @__PURE__ */ __name((acc, [k, v]) => (acc[k.charCodeAt(0)] = v, acc), "char");
  Object.entries({
    R: /* @__PURE__ */ __name((x2) => {
      let i = 1;
      const r = state[x2.readUInt32BE(i)] = {
        schema: x2.toString("utf8", i += 4, i = x2.indexOf(0, i)) || "pg_catalog",
        table: x2.toString("utf8", i + 1, i = x2.indexOf(0, i + 1)),
        columns: Array(x2.readUInt16BE(i += 2)),
        keys: []
      };
      i += 2;
      let columnIndex = 0, column;
      while (i < x2.length) {
        column = r.columns[columnIndex++] = {
          key: x2[i++],
          name: transform.column.from ? transform.column.from(x2.toString("utf8", i, i = x2.indexOf(0, i))) : x2.toString("utf8", i, i = x2.indexOf(0, i)),
          type: x2.readUInt32BE(i += 1),
          parser: parsers2[x2.readUInt32BE(i)],
          atttypmod: x2.readUInt32BE(i += 4)
        };
        column.key && r.keys.push(column);
        i += 4;
      }
    }, "R"),
    Y: /* @__PURE__ */ __name(() => {
    }, "Y"),
    // Type
    O: /* @__PURE__ */ __name(() => {
    }, "O"),
    // Origin
    B: /* @__PURE__ */ __name((x2) => {
      state.date = Time(x2.readBigInt64BE(9));
      state.lsn = x2.subarray(1, 9);
    }, "B"),
    I: /* @__PURE__ */ __name((x2) => {
      let i = 1;
      const relation = state[x2.readUInt32BE(i)];
      const { row } = tuples(x2, relation.columns, i += 7, transform);
      handle(row, {
        command: "insert",
        relation
      });
    }, "I"),
    D: /* @__PURE__ */ __name((x2) => {
      let i = 1;
      const relation = state[x2.readUInt32BE(i)];
      i += 4;
      const key = x2[i] === 75;
      handle(
        key || x2[i] === 79 ? tuples(x2, relation.columns, i += 3, transform).row : null,
        {
          command: "delete",
          relation,
          key
        }
      );
    }, "D"),
    U: /* @__PURE__ */ __name((x2) => {
      let i = 1;
      const relation = state[x2.readUInt32BE(i)];
      i += 4;
      const key = x2[i] === 75;
      const xs = key || x2[i] === 79 ? tuples(x2, relation.columns, i += 3, transform) : null;
      xs && (i = xs.i);
      const { row } = tuples(x2, relation.columns, i + 3, transform);
      handle(row, {
        command: "update",
        relation,
        key,
        old: xs && xs.row
      });
    }, "U"),
    T: /* @__PURE__ */ __name(() => {
    }, "T"),
    // Truncate,
    C: /* @__PURE__ */ __name(() => {
    }, "C")
    // Commit
  }).reduce(char, {})[x[0]](x);
}
__name(parse, "parse");
function tuples(x, columns, xi, transform) {
  let type, column, value;
  const row = transform.raw ? new Array(columns.length) : {};
  for (let i = 0; i < columns.length; i++) {
    type = x[xi++];
    column = columns[i];
    value = type === 110 ? null : type === 117 ? void 0 : column.parser === void 0 ? x.toString("utf8", xi + 4, xi += 4 + x.readUInt32BE(xi)) : column.parser.array === true ? column.parser(x.toString("utf8", xi + 5, xi += 4 + x.readUInt32BE(xi))) : column.parser(x.toString("utf8", xi + 4, xi += 4 + x.readUInt32BE(xi)));
    transform.raw ? row[i] = transform.raw === true ? value : transform.value.from ? transform.value.from(value, column) : value : row[column.name] = transform.value.from ? transform.value.from(value, column) : value;
  }
  return { i: xi, row: transform.row.from ? transform.row.from(row) : row };
}
__name(tuples, "tuples");
function parseEvent(x) {
  const xs = x.match(/^(\*|insert|update|delete)?:?([^.]+?\.?[^=]+)?=?(.+)?/i) || [];
  if (!xs)
    throw new Error("Malformed subscribe pattern: " + x);
  const [, command, path, key] = xs;
  return (command || "*") + (path ? ":" + (path.indexOf(".") === -1 ? "public." + path : path) : "") + (key ? "=" + key : "");
}
__name(parseEvent, "parseEvent");

// node_modules/postgres/cf/src/large.js
import Stream2 from "node:stream";
function largeObject(sql, oid, mode = 131072 | 262144) {
  return new Promise(async (resolve, reject) => {
    await sql.begin(async (sql2) => {
      let finish;
      !oid && ([{ oid }] = await sql2`select lo_creat(-1) as oid`);
      const [{ fd }] = await sql2`select lo_open(${oid}, ${mode}) as fd`;
      const lo = {
        writable,
        readable,
        close: /* @__PURE__ */ __name(() => sql2`select lo_close(${fd})`.then(finish), "close"),
        tell: /* @__PURE__ */ __name(() => sql2`select lo_tell64(${fd})`, "tell"),
        read: /* @__PURE__ */ __name((x) => sql2`select loread(${fd}, ${x}) as data`, "read"),
        write: /* @__PURE__ */ __name((x) => sql2`select lowrite(${fd}, ${x})`, "write"),
        truncate: /* @__PURE__ */ __name((x) => sql2`select lo_truncate64(${fd}, ${x})`, "truncate"),
        seek: /* @__PURE__ */ __name((x, whence = 0) => sql2`select lo_lseek64(${fd}, ${x}, ${whence})`, "seek"),
        size: /* @__PURE__ */ __name(() => sql2`
          select
            lo_lseek64(${fd}, location, 0) as position,
            seek.size
          from (
            select
              lo_lseek64($1, 0, 2) as size,
              tell.location
            from (select lo_tell64($1) as location) tell
          ) seek
        `, "size")
      };
      resolve(lo);
      return new Promise(async (r) => finish = r);
      async function readable({
        highWaterMark = 2048 * 8,
        start = 0,
        end = Infinity
      } = {}) {
        let max = end - start;
        start && await lo.seek(start);
        return new Stream2.Readable({
          highWaterMark,
          async read(size2) {
            const l = size2 > max ? size2 - max : size2;
            max -= size2;
            const [{ data }] = await lo.read(l);
            this.push(data);
            if (data.length < size2)
              this.push(null);
          }
        });
      }
      __name(readable, "readable");
      async function writable({
        highWaterMark = 2048 * 8,
        start = 0
      } = {}) {
        start && await lo.seek(start);
        return new Stream2.Writable({
          highWaterMark,
          write(chunk, encoding, callback) {
            lo.write(chunk).then(() => callback(), callback);
          }
        });
      }
      __name(writable, "writable");
    }).catch(reject);
  });
}
__name(largeObject, "largeObject");

// node_modules/postgres/cf/src/index.js
Object.assign(Postgres, {
  PostgresError,
  toPascal,
  pascal,
  toCamel,
  camel,
  toKebab,
  kebab,
  fromPascal,
  fromCamel,
  fromKebab,
  BigInt: {
    to: 20,
    from: [20],
    parse: /* @__PURE__ */ __name((x) => BigInt(x), "parse"),
    // eslint-disable-line
    serialize: /* @__PURE__ */ __name((x) => x.toString(), "serialize")
  }
});
var src_default = Postgres;
function Postgres(a, b2) {
  const options = parseOptions(a, b2), subscribe = options.no_subscribe || Subscribe(Postgres, { ...options });
  let ending = false;
  const queries = queue_default(), connecting = queue_default(), reserved = queue_default(), closed = queue_default(), ended = queue_default(), open = queue_default(), busy = queue_default(), full = queue_default(), queues = { connecting, reserved, closed, ended, open, busy, full };
  const connections = [...Array(options.max)].map(() => connection_default(options, queues, { onopen, onend, onclose }));
  const sql = Sql(handler);
  Object.assign(sql, {
    get parameters() {
      return options.parameters;
    },
    largeObject: largeObject.bind(null, sql),
    subscribe,
    CLOSE,
    END: CLOSE,
    PostgresError,
    options,
    reserve,
    listen,
    begin,
    close,
    end
  });
  return sql;
  function Sql(handler2) {
    handler2.debug = options.debug;
    Object.entries(options.types).reduce((acc, [name, type]) => {
      acc[name] = (x) => new Parameter(x, type.to);
      return acc;
    }, typed);
    Object.assign(sql2, {
      types: typed,
      typed,
      unsafe,
      notify,
      array,
      json,
      file
    });
    return sql2;
    function typed(value, type) {
      return new Parameter(value, type);
    }
    __name(typed, "typed");
    function sql2(strings, ...args) {
      const query = Array.isArray(strings) && Array.isArray(strings.raw) ? new Query(strings, args, handler2, cancel) : typeof strings === "string" && !args.length ? new Identifier(options.transform.column.to ? options.transform.column.to(strings) : strings) : new Builder(strings, args);
      return query;
    }
    __name(sql2, "sql");
    function unsafe(string, args = [], options2 = {}) {
      arguments.length === 2 && !Array.isArray(args) && (options2 = args, args = []);
      const query = new Query([string], args, handler2, cancel, {
        prepare: false,
        ...options2,
        simple: "simple" in options2 ? options2.simple : args.length === 0
      });
      return query;
    }
    __name(unsafe, "unsafe");
    function file(path, args = [], options2 = {}) {
      arguments.length === 2 && !Array.isArray(args) && (options2 = args, args = []);
      const query = new Query([], args, (query2) => {
        fs.readFile(path, "utf8", (err, string) => {
          if (err)
            return query2.reject(err);
          query2.strings = [string];
          handler2(query2);
        });
      }, cancel, {
        ...options2,
        simple: "simple" in options2 ? options2.simple : args.length === 0
      });
      return query;
    }
    __name(file, "file");
  }
  __name(Sql, "Sql");
  async function listen(name, fn, onlisten) {
    const listener = { fn, onlisten };
    const sql2 = listen.sql || (listen.sql = Postgres({
      ...options,
      max: 1,
      idle_timeout: null,
      max_lifetime: null,
      fetch_types: false,
      onclose() {
        Object.entries(listen.channels).forEach(([name2, { listeners }]) => {
          delete listen.channels[name2];
          Promise.all(listeners.map((l) => listen(name2, l.fn, l.onlisten).catch(() => {
          })));
        });
      },
      onnotify(c, x) {
        c in listen.channels && listen.channels[c].listeners.forEach((l) => l.fn(x));
      }
    }));
    const channels = listen.channels || (listen.channels = {}), exists = name in channels;
    if (exists) {
      channels[name].listeners.push(listener);
      const result2 = await channels[name].result;
      listener.onlisten && listener.onlisten();
      return { state: result2.state, unlisten };
    }
    channels[name] = { result: sql2`listen ${sql2.unsafe('"' + name.replace(/"/g, '""') + '"')}`, listeners: [listener] };
    const result = await channels[name].result;
    listener.onlisten && listener.onlisten();
    return { state: result.state, unlisten };
    async function unlisten() {
      if (name in channels === false)
        return;
      channels[name].listeners = channels[name].listeners.filter((x) => x !== listener);
      if (channels[name].listeners.length)
        return;
      delete channels[name];
      return sql2`unlisten ${sql2.unsafe('"' + name.replace(/"/g, '""') + '"')}`;
    }
    __name(unlisten, "unlisten");
  }
  __name(listen, "listen");
  async function notify(channel, payload) {
    return await sql`select pg_notify(${channel}, ${"" + payload})`;
  }
  __name(notify, "notify");
  async function reserve() {
    const queue = queue_default();
    const c = open.length ? open.shift() : await new Promise((resolve, reject) => {
      const query = { reserve: resolve, reject };
      queries.push(query);
      closed.length && connect(closed.shift(), query);
    });
    move(c, reserved);
    c.reserved = () => queue.length ? c.execute(queue.shift()) : move(c, reserved);
    c.reserved.release = true;
    const sql2 = Sql(handler2);
    sql2.release = () => {
      c.reserved = null;
      onopen(c);
    };
    return sql2;
    function handler2(q) {
      c.queue === full ? queue.push(q) : c.execute(q) || move(c, full);
    }
    __name(handler2, "handler");
  }
  __name(reserve, "reserve");
  async function begin(options2, fn) {
    !fn && (fn = options2, options2 = "");
    const queries2 = queue_default();
    let savepoints = 0, connection2, prepare = null;
    try {
      await sql.unsafe("begin " + options2.replace(/[^a-z ]/ig, ""), [], { onexecute }).execute();
      return await Promise.race([
        scope(connection2, fn),
        new Promise((_, reject) => connection2.onclose = reject)
      ]);
    } catch (error) {
      throw error;
    }
    async function scope(c, fn2, name) {
      const sql2 = Sql(handler2);
      sql2.savepoint = savepoint;
      sql2.prepare = (x) => prepare = x.replace(/[^a-z0-9$-_. ]/gi);
      let uncaughtError, result;
      name && await sql2`savepoint ${sql2(name)}`;
      try {
        result = await new Promise((resolve, reject) => {
          const x = fn2(sql2);
          Promise.resolve(Array.isArray(x) ? Promise.all(x) : x).then(resolve, reject);
        });
        if (uncaughtError)
          throw uncaughtError;
      } catch (e) {
        await (name ? sql2`rollback to ${sql2(name)}` : sql2`rollback`);
        throw e instanceof PostgresError && e.code === "25P02" && uncaughtError || e;
      }
      if (!name) {
        prepare ? await sql2`prepare transaction '${sql2.unsafe(prepare)}'` : await sql2`commit`;
      }
      return result;
      function savepoint(name2, fn3) {
        if (Array.isArray(name2) && Array.isArray(name2.raw))
          return savepoint((sql3) => sql3.apply(sql3, arguments));
        arguments.length === 1 && (fn3 = name2, name2 = null);
        return scope(c, fn3, "s" + savepoints++ + (name2 ? "_" + name2 : ""));
      }
      __name(savepoint, "savepoint");
      function handler2(q) {
        q.catch((e) => uncaughtError || (uncaughtError = e));
        c.queue === full ? queries2.push(q) : c.execute(q) || move(c, full);
      }
      __name(handler2, "handler");
    }
    __name(scope, "scope");
    function onexecute(c) {
      connection2 = c;
      move(c, reserved);
      c.reserved = () => queries2.length ? c.execute(queries2.shift()) : move(c, reserved);
    }
    __name(onexecute, "onexecute");
  }
  __name(begin, "begin");
  function move(c, queue) {
    c.queue.remove(c);
    queue.push(c);
    c.queue = queue;
    queue === open ? c.idleTimer.start() : c.idleTimer.cancel();
    return c;
  }
  __name(move, "move");
  function json(x) {
    return new Parameter(x, 3802);
  }
  __name(json, "json");
  function array(x, type) {
    if (!Array.isArray(x))
      return array(Array.from(arguments));
    return new Parameter(x, type || (x.length ? inferType(x) || 25 : 0), options.shared.typeArrayMap);
  }
  __name(array, "array");
  function handler(query) {
    if (ending)
      return query.reject(Errors.connection("CONNECTION_ENDED", options, options));
    if (open.length)
      return go(open.shift(), query);
    if (closed.length)
      return connect(closed.shift(), query);
    busy.length ? go(busy.shift(), query) : queries.push(query);
  }
  __name(handler, "handler");
  function go(c, query) {
    return c.execute(query) ? move(c, busy) : move(c, full);
  }
  __name(go, "go");
  function cancel(query) {
    return new Promise((resolve, reject) => {
      query.state ? query.active ? connection_default(options).cancel(query.state, resolve, reject) : query.cancelled = { resolve, reject } : (queries.remove(query), query.cancelled = true, query.reject(Errors.generic("57014", "canceling statement due to user request")), resolve());
    });
  }
  __name(cancel, "cancel");
  async function end({ timeout = null } = {}) {
    if (ending)
      return ending;
    await 1;
    let timer2;
    return ending = Promise.race([
      new Promise((r) => timeout !== null && (timer2 = setTimeout(destroy, timeout * 1e3, r))),
      Promise.all(connections.map((c) => c.end()).concat(
        listen.sql ? listen.sql.end({ timeout: 0 }) : [],
        subscribe.sql ? subscribe.sql.end({ timeout: 0 }) : []
      ))
    ]).then(() => clearTimeout(timer2));
  }
  __name(end, "end");
  async function close() {
    await Promise.all(connections.map((c) => c.end()));
  }
  __name(close, "close");
  async function destroy(resolve) {
    await Promise.all(connections.map((c) => c.terminate()));
    while (queries.length)
      queries.shift().reject(Errors.connection("CONNECTION_DESTROYED", options));
    resolve();
  }
  __name(destroy, "destroy");
  function connect(c, query) {
    move(c, connecting);
    c.connect(query);
    return c;
  }
  __name(connect, "connect");
  function onend(c) {
    move(c, ended);
  }
  __name(onend, "onend");
  function onopen(c) {
    if (queries.length === 0)
      return move(c, open);
    let max = Math.ceil(queries.length / (connecting.length + 1)), ready = true;
    while (ready && queries.length && max-- > 0) {
      const query = queries.shift();
      if (query.reserve)
        return query.reserve(c);
      ready = c.execute(query);
    }
    ready ? move(c, busy) : move(c, full);
  }
  __name(onopen, "onopen");
  function onclose(c, e) {
    move(c, closed);
    c.reserved = null;
    c.onclose && (c.onclose(e), c.onclose = null);
    options.onclose && options.onclose(c.id);
    queries.length && connect(c, queries.shift());
  }
  __name(onclose, "onclose");
}
__name(Postgres, "Postgres");
function parseOptions(a, b2) {
  if (a && a.shared)
    return a;
  const env = process.env, o = (!a || typeof a === "string" ? b2 : a) || {}, { url, multihost } = parseUrl(a), query = [...url.searchParams].reduce((a2, [b3, c]) => (a2[b3] = c, a2), {}), host = o.hostname || o.host || multihost || url.hostname || env.PGHOST || "localhost", port = o.port || url.port || env.PGPORT || 5432, user = o.user || o.username || url.username || env.PGUSERNAME || env.PGUSER || osUsername();
  o.no_prepare && (o.prepare = false);
  query.sslmode && (query.ssl = query.sslmode, delete query.sslmode);
  "timeout" in o && (console.log("The timeout option is deprecated, use idle_timeout instead"), o.idle_timeout = o.timeout);
  query.sslrootcert === "system" && (query.ssl = "verify-full");
  const ints = ["idle_timeout", "connect_timeout", "max_lifetime", "max_pipeline", "backoff", "keep_alive"];
  const defaults = {
    max: globalThis.Cloudflare ? 3 : 10,
    ssl: false,
    sslnegotiation: null,
    idle_timeout: null,
    connect_timeout: 30,
    max_lifetime,
    max_pipeline: 100,
    backoff,
    keep_alive: 60,
    prepare: true,
    debug: false,
    fetch_types: true,
    publications: "alltables",
    target_session_attrs: null
  };
  return {
    host: Array.isArray(host) ? host : host.split(",").map((x) => x.split(":")[0]),
    port: Array.isArray(port) ? port : host.split(",").map((x) => parseInt(x.split(":")[1] || port)),
    path: o.path || host.indexOf("/") > -1 && host + "/.s.PGSQL." + port,
    database: o.database || o.db || (url.pathname || "").slice(1) || env.PGDATABASE || user,
    user,
    pass: o.pass || o.password || url.password || env.PGPASSWORD || "",
    ...Object.entries(defaults).reduce(
      (acc, [k, d]) => {
        const value = k in o ? o[k] : k in query ? query[k] === "disable" || query[k] === "false" ? false : query[k] : env["PG" + k.toUpperCase()] || d;
        acc[k] = typeof value === "string" && ints.includes(k) ? +value : value;
        return acc;
      },
      {}
    ),
    connection: {
      application_name: env.PGAPPNAME || "postgres.js",
      ...o.connection,
      ...Object.entries(query).reduce((acc, [k, v]) => (k in defaults || (acc[k] = v), acc), {})
    },
    types: o.types || {},
    target_session_attrs: tsa(o, url, env),
    onnotice: o.onnotice,
    onnotify: o.onnotify,
    onclose: o.onclose,
    onparameter: o.onparameter,
    socket: o.socket,
    transform: parseTransform(o.transform || { undefined: void 0 }),
    parameters: {},
    shared: { retries: 0, typeArrayMap: {} },
    ...mergeUserTypes(o.types)
  };
}
__name(parseOptions, "parseOptions");
function tsa(o, url, env) {
  const x = o.target_session_attrs || url.searchParams.get("target_session_attrs") || env.PGTARGETSESSIONATTRS;
  if (!x || ["read-write", "read-only", "primary", "standby", "prefer-standby"].includes(x))
    return x;
  throw new Error("target_session_attrs " + x + " is not supported");
}
__name(tsa, "tsa");
function backoff(retries) {
  return (0.5 + Math.random() / 2) * Math.min(3 ** retries / 100, 20);
}
__name(backoff, "backoff");
function max_lifetime() {
  return 60 * (30 + Math.random() * 30);
}
__name(max_lifetime, "max_lifetime");
function parseTransform(x) {
  return {
    undefined: x.undefined,
    column: {
      from: typeof x.column === "function" ? x.column : x.column && x.column.from,
      to: x.column && x.column.to
    },
    value: {
      from: typeof x.value === "function" ? x.value : x.value && x.value.from,
      to: x.value && x.value.to
    },
    row: {
      from: typeof x.row === "function" ? x.row : x.row && x.row.from,
      to: x.row && x.row.to
    }
  };
}
__name(parseTransform, "parseTransform");
function parseUrl(url) {
  if (!url || typeof url !== "string")
    return { url: { searchParams: /* @__PURE__ */ new Map() } };
  let host = url;
  host = host.slice(host.indexOf("://") + 3).split(/[?/]/)[0];
  host = decodeURIComponent(host.slice(host.indexOf("@") + 1));
  const urlObj = new URL(url.replace(host, host.split(",")[0]));
  return {
    url: {
      username: decodeURIComponent(urlObj.username),
      password: decodeURIComponent(urlObj.password),
      host: urlObj.host,
      hostname: urlObj.hostname,
      port: urlObj.port,
      pathname: urlObj.pathname,
      searchParams: urlObj.searchParams
    },
    multihost: host.indexOf(",") > -1 && host
  };
}
__name(parseUrl, "parseUrl");
function osUsername() {
  try {
    return os.userInfo().username;
  } catch (_) {
    return process.env.USERNAME || process.env.USER || process.env.LOGNAME;
  }
}
__name(osUsername, "osUsername");

// src/platform/postgres/client.ts
function createPostgresClient(connectionString) {
  return src_default(connectionString, {
    max: 2,
    prepare: false,
    fetch_types: false,
    idle_timeout: 5,
    connect_timeout: 10
  });
}
__name(createPostgresClient, "createPostgresClient");
function scheduleClientClose(ctx, sql) {
  const closePromise = sql.end({ timeout: 5 }).catch(() => void 0);
  if (ctx) {
    ctx.waitUntil(closePromise);
  }
}
__name(scheduleClientClose, "scheduleClientClose");
async function pingPostgres(sql) {
  await sql`SELECT 1`;
  return true;
}
__name(pingPostgres, "pingPostgres");

// src/http/handlers/healthHandler.ts
function handleLiveness(c) {
  return writeJson(c, 200, {
    status: "ok",
    service: "flipverse-worker-api",
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
}
__name(handleLiveness, "handleLiveness");
async function handleReadiness(c) {
  let db = "unconfigured";
  if (c.env.HYPERDRIVE?.connectionString) {
    try {
      await pingPostgres(c.get("getSql")());
      db = "ok";
    } catch {
      db = "error";
    }
  }
  const r2 = c.get("r2").hasBucket() ? "ok" : "unconfigured";
  const healthy = db !== "error";
  return writeJson(c, healthy ? 200 : 503, {
    status: healthy ? "ready" : "degraded",
    service: "flipverse-worker-api",
    checks: { db, r2 },
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
}
__name(handleReadiness, "handleReadiness");
async function handleHealth(c) {
  return handleReadiness(c);
}
__name(handleHealth, "handleHealth");
function handleStorageStatus(c) {
  const cfg = c.get("config");
  const r2 = c.get("r2");
  return writeJson(c, 200, {
    configured: r2.hasBucket(),
    presignConfigured: r2.isPresignConfigured(),
    bucket: cfg.r2BucketName || "flipverse",
    publicBaseUrl: cfg.r2PublicBaseUrl || null
  });
}
__name(handleStorageStatus, "handleStorageStatus");

// src/http/handlers/platformHandler.ts
var platformRepo = new PlatformRepo();
var flipbookRepo2 = new FlipbookRepo();
var ALLOWED_ANALYTICS_EVENTS = /* @__PURE__ */ new Set([
  "view",
  "page_turn",
  "download",
  "print",
  "share",
  "lead_submit",
  "ai_chat"
]);
var ALLOWED_WEBHOOK_EVENTS = /* @__PURE__ */ new Set([
  "flipbook.created",
  "flipbook.published",
  "flipbook.deleted",
  "lead.captured",
  "share.unlocked"
]);
var analyticsSchema = external_exports.object({
  flipbookId: external_exports.string().default(""),
  event: external_exports.string().optional().default("view"),
  pageNumber: external_exports.number().int().optional().default(1),
  device: external_exports.string().optional().default("desktop")
});
var billingVerifySchema = external_exports.object({
  razorpay_payment_id: external_exports.string().min(1),
  razorpay_subscription_id: external_exports.string().min(1),
  razorpay_signature: external_exports.string().min(1)
});
var billingPlanSchema = external_exports.object({
  plan: external_exports.enum(["standard", "enterprise"]),
  interval: external_exports.enum(["monthly", "annual"]).optional().default("monthly")
});
var billingCancelSchema = external_exports.object({
  cancelAtCycleEnd: external_exports.boolean().optional().default(true)
});
var createKeySchema = external_exports.object({
  name: external_exports.string().min(1),
  scopes: external_exports.array(external_exports.string()).optional()
});
var createWebhookSchema = external_exports.object({
  url: external_exports.string().min(1),
  events: external_exports.array(external_exports.string()).optional().default([])
});
var addDomainSchema = external_exports.object({
  domain: external_exports.string().min(1),
  flipbookId: external_exports.string().min(1)
});
function defaultRoleForPlan(plan) {
  if (plan === "enterprise") return "admin";
  if (plan === "standard") return "editor";
  return "viewer";
}
__name(defaultRoleForPlan, "defaultRoleForPlan");
function buildRazorpayAuthHeader(keyId, keySecret) {
  return `Basic ${btoa(`${keyId}:${keySecret}`)}`;
}
__name(buildRazorpayAuthHeader, "buildRazorpayAuthHeader");
async function runWorkersAi(c, messages2, maxTokens = 512) {
  const cfg = c.get("config");
  const ai = c.env.AI;
  if (ai) {
    try {
      const options = cfg.aiGatewayId ? { gateway: { id: cfg.aiGatewayId } } : void 0;
      const result = await ai.run(
        "@cf/meta/llama-3-8b-instruct",
        {
          messages: messages2,
          max_tokens: maxTokens,
          temperature: 0.2
        },
        options
      );
      const text = typeof result?.response === "string" ? result.response.trim() : "";
      return text || null;
    } catch {
      return null;
    }
  }
  if (!cfg.cloudflareAccountId || !cfg.cloudflareApiToken) return null;
  try {
    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${cfg.cloudflareAccountId}/ai/run/@cf/meta/llama-3-8b-instruct`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.cloudflareApiToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ messages: messages2, max_tokens: maxTokens, temperature: 0.2 })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = typeof data?.result?.response === "string" ? data.result.response.trim() : "";
    return text || null;
  } catch {
    return null;
  }
}
__name(runWorkersAi, "runWorkersAi");
function handleGetPlans(c) {
  c.header("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
  return writeJson(c, 200, {
    free: {
      tier: "free",
      name: "Free",
      priceMonthly: 0,
      priceAnnual: 0,
      flipbookLimit: 3,
      dailyShareLimit: FREE_DAILY_SHARE_LIMIT,
      storageLimitMB: 1024,
      maxCollections: 5,
      maxCategories: 10,
      maxMediaAssets: 50,
      maxLeadsPerBook: 50,
      analyticsRetentionDays: 7,
      dailyAiRequests: 5,
      canEmbed: true,
      maxEmbedOrigins: 3,
      removeWatermark: false,
      customLogo: true,
      passwordProtection: true,
      analytics: true,
      leadCapture: true,
      customDomain: false
    },
    standard: {
      tier: "standard",
      name: "Standard",
      priceMonthly: 19,
      priceAnnual: 15,
      flipbookLimit: -1,
      dailyShareLimit: STANDARD_DAILY_SHARE_LIMIT,
      storageLimitMB: 25600,
      removeWatermark: true,
      customLogo: true,
      passwordProtection: true,
      analytics: true,
      leadCapture: false,
      customDomain: false
    },
    enterprise: {
      tier: "enterprise",
      name: "Enterprise",
      priceMonthly: 49,
      priceAnnual: 39,
      flipbookLimit: -1,
      dailyShareLimit: null,
      storageLimitMB: 256e3,
      removeWatermark: true,
      customLogo: true,
      passwordProtection: true,
      analytics: true,
      leadCapture: true,
      customDomain: true
    }
  });
}
__name(handleGetPlans, "handleGetPlans");
async function handleEnqueueConversion(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const cfg = c.get("config");
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const raw2 = await decodeJson(c.req.raw, cfg.maxBodyBytes, true);
  if (cfg.workerEnqueueUrl) {
    try {
      validateOutboundUrl(cfg.workerEnqueueUrl, cfg.env === "production");
    } catch {
      throw badRequest("Invalid worker enqueue URL configuration.");
    }
  }
  const job = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo2.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    const r2Prefix = `flipbooks/${bookId}/`;
    const created = await platformRepo.createConversionJob(tx, {
      flipbookId: bookId,
      userId: identity.clerkUserId,
      orgId: (raw2.orgId ?? "").trim(),
      r2SourceKey: (raw2.r2SourceKey ?? "").trim(),
      r2Prefix
    });
    return created;
  });
  if (cfg.workerEnqueueUrl) {
    const payload = {
      jobId: job.id,
      flipbookId: job.flipbookId,
      userId: job.userId,
      orgId: job.orgId || void 0,
      r2SourceKey: job.r2SourceKey,
      r2_prefix: job.r2Prefix
    };
    const headers = { "Content-Type": "application/json" };
    if (cfg.workerSharedSecret) headers["x-worker-secret"] = cfg.workerSharedSecret;
    let res;
    try {
      res = await fetch(cfg.workerEnqueueUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        redirect: "error"
      });
    } catch {
      await withWorkspaceTx(
        c.get("getSql")(),
        { userId: identity.clerkUserId },
        (tx) => platformRepo.markConversionJobFailed(tx, job.id, "Failed to reach PDF worker.")
      ).catch(() => void 0);
      throw new AppError({
        status: 502,
        code: ErrorCodes.ServiceUnavailable,
        message: "Failed to enqueue conversion job."
      });
    }
    if (res.status >= 400) {
      await withWorkspaceTx(
        c.get("getSql")(),
        { userId: identity.clerkUserId },
        (tx) => platformRepo.markConversionJobFailed(tx, job.id, `Worker returned ${res.status}`)
      ).catch(() => void 0);
      throw new AppError({
        status: 502,
        code: ErrorCodes.ServiceUnavailable,
        message: "Worker rejected conversion job."
      });
    }
  }
  return writeJson(c, 202, { job });
}
__name(handleEnqueueConversion, "handleEnqueueConversion");
async function handleGetJobStatus(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const jobId = (c.req.param("jobId") ?? "").trim();
  const job = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.getConversionJobForUser(tx, jobId, identity.clerkUserId)
  );
  return writeJson(c, 200, { job });
}
__name(handleGetJobStatus, "handleGetJobStatus");
async function handleAnalyticsIngest(c) {
  const raw2 = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const parsed = analyticsSchema.safeParse(raw2);
  if (!parsed.success || !isUUID(parsed.data.flipbookId)) {
    throw badRequest("valid flipbookId UUID is required.");
  }
  const eventType = parsed.data.event || "view";
  if (!ALLOWED_ANALYTICS_EVENTS.has(eventType)) {
    throw badRequest("invalid analytics event type.");
  }
  const pageNumber = parsed.data.pageNumber >= 1 ? parsed.data.pageNumber : 1;
  const deviceRaw = parsed.data.device || "desktop";
  const deviceType = deviceRaw === "mobile" || deviceRaw === "tablet" ? deviceRaw : "desktop";
  const identity = c.get("identity");
  await withWorkspaceTx(c.get("getSql")(), { userId: identity?.clerkUserId ?? "" }, async (tx) => {
    if (!identity?.clerkUserId) {
      const fb = await flipbookRepo2.getByIdOrSlug(tx, parsed.data.flipbookId);
      if (fb.visibility === "private" || fb.publishStatus === "draft") {
        throw notFound("Flipbook not found.");
      }
    }
    await platformRepo.insertAnalyticsEvent(tx, {
      flipbookId: parsed.data.flipbookId,
      eventType,
      pageNumber,
      deviceType
    });
  });
  return writeJson(c, 202, { queued: true, persisted: true });
}
__name(handleAnalyticsIngest, "handleAnalyticsIngest");
async function handleAnalyticsFlush(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  if (!c.get("config").adminUserIds.includes(identity.clerkUserId)) {
    throw forbidden(ErrorCodes.Forbidden, "Admin privileges required to flush analytics batches.");
  }
  return writeJson(c, 200, { flushed: 0, mode: "direct_persist" });
}
__name(handleAnalyticsFlush, "handleAnalyticsFlush");
async function handleGetFlipbookAnalytics(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const data = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo2.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return platformRepo.getFlipbookAnalytics(tx, bookId);
  });
  return writeJson(c, 200, data);
}
__name(handleGetFlipbookAnalytics, "handleGetFlipbookAnalytics");
async function handleAiSummary(c) {
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const identity = c.get("identity");
  const fb = await withWorkspaceTx(c.get("getSql")(), { userId: identity?.clerkUserId ?? "" }, async (tx) => {
    const book = await flipbookRepo2.getByIdOrSlug(tx, idOrSlug);
    if (book.visibility !== "public" && book.userId !== identity?.clerkUserId) {
      throw notFound("Flipbook not found.");
    }
    if (!book.allowAiAssistant && book.userId !== identity?.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, "AI assistant is disabled for this publication.");
    }
    return book;
  });
  const cacheKey = `${fb.id}:v${Math.max(1, fb.version)}`;
  const cachedSummary = await readEdgeCacheJson("ai_summary", cacheKey);
  if (cachedSummary) {
    c.header("Cache-Control", "public, max-age=3600, stale-while-revalidate=7200");
    return writeJson(c, 200, cachedSummary);
  }
  const raw2 = await runWorkersAi(
    c,
    [
      {
        role: "system",
        content: 'Respond ONLY with valid JSON: {"summary":"...","keyTakeaways":["..."],"readingTimeMinutes":2}'
      },
      { role: "user", content: `${fb.title}
${fb.description ?? ""}` }
    ],
    512
  );
  if (raw2) {
    try {
      const parsed = JSON.parse(raw2);
      if (parsed && parsed.summary) {
        scheduleBackground(c, writeEdgeCacheJson("ai_summary", cacheKey, parsed, 3600, 7200));
        c.header("Cache-Control", "public, max-age=3600, stale-while-revalidate=7200");
        return writeJson(c, 200, parsed);
      }
    } catch {
      const fallback = {
        summary: raw2,
        keyTakeaways: ["Interactive digital flipbook", `${fb.pages.length} pages`],
        readingTimeMinutes: 1
      };
      scheduleBackground(c, writeEdgeCacheJson("ai_summary", cacheKey, fallback, 3600, 7200));
      c.header("Cache-Control", "public, max-age=3600, stale-while-revalidate=7200");
      return writeJson(c, 200, fallback);
    }
  }
  return writeJson(c, 200, {
    summary: `${fb.title} \u2014 ${fb.pages.length} page interactive flipbook.`,
    keyTakeaways: ["Interactive digital flipbook", `${fb.pages.length} pages`],
    readingTimeMinutes: 1
  });
}
__name(handleAiSummary, "handleAiSummary");
async function handleAiChat(c) {
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const identity = c.get("identity");
  const body = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) throw badRequest("question is required.");
  if (question.length > 1e3) {
    throw validationError("Question must not exceed 1000 characters.", [
      { field: "question", code: "OUT_OF_RANGE", message: "maximum 1000 characters" }
    ]);
  }
  const fb = await withWorkspaceTx(c.get("getSql")(), { userId: identity?.clerkUserId ?? "" }, async (tx) => {
    const book = await flipbookRepo2.getByIdOrSlug(tx, idOrSlug);
    if (book.visibility !== "public" && book.userId !== identity?.clerkUserId) {
      throw notFound("Flipbook not found.");
    }
    if (!book.allowAiAssistant && book.userId !== identity?.clerkUserId) {
      throw forbidden(ErrorCodes.Forbidden, "AI assistant is disabled for this publication.");
    }
    return book;
  });
  const answer = await runWorkersAi(
    c,
    [
      { role: "system", content: "Answer concisely based on the publication." },
      { role: "user", content: `${fb.title}: ${question}` }
    ],
    600
  );
  if (answer) {
    return writeJson(c, 200, { answer, citations: [] });
  }
  return writeJson(c, 200, {
    answer: `AI assistant is currently unavailable for "${fb.title}".`,
    citations: []
  });
}
__name(handleAiChat, "handleAiChat");
async function handleListDeveloperKeys(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const keys = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.listDeveloperKeys(tx, identity.clerkUserId)
  );
  return writeJson(c, 200, { keys });
}
__name(handleListDeveloperKeys, "handleListDeveloperKeys");
async function handleCreateDeveloperKey(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const raw2 = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const parsed = createKeySchema.safeParse(raw2);
  if (!parsed.success || !parsed.data.name.trim()) {
    throw badRequest("name is required.");
  }
  const scopes = parsed.data.scopes && parsed.data.scopes.length > 0 ? parsed.data.scopes : ["flipbooks:read", "flipbooks:write"];
  const workspaceId = (c.req.header("x-org-id") ?? "").trim();
  const created = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.createDeveloperKey(
      tx,
      identity.clerkUserId,
      workspaceId,
      parsed.data.name.trim(),
      scopes
    )
  );
  return writeJson(c, 201, created);
}
__name(handleCreateDeveloperKey, "handleCreateDeveloperKey");
async function handleDeleteDeveloperKey(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const keyId = (c.req.param("keyId") ?? "").trim();
  const revokedHash = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.deleteDeveloperKey(tx, identity.clerkUserId, keyId)
  );
  if (revokedHash) {
    await invalidateApiKeyCache(revokedHash);
  }
  return writeNoContent(c);
}
__name(handleDeleteDeveloperKey, "handleDeleteDeveloperKey");
async function handleRotateDeveloperKey(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const keyId = (c.req.param("keyId") ?? "").trim();
  const workspaceId = (c.req.header("x-workspace-id") ?? c.req.header("x-org-id") ?? "").trim();
  const { oldKeyHash, created } = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: workspaceId || void 0 },
    (tx) => platformRepo.rotateDeveloperKey(tx, identity.clerkUserId, workspaceId, keyId)
  );
  await invalidateApiKeyCache(oldKeyHash);
  return writeJson(c, 201, created);
}
__name(handleRotateDeveloperKey, "handleRotateDeveloperKey");
async function handleListDeveloperWebhooks(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const webhooks = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.listDeveloperWebhooks(tx, identity.clerkUserId)
  );
  return writeJson(c, 200, { webhooks });
}
__name(handleListDeveloperWebhooks, "handleListDeveloperWebhooks");
async function handleCreateDeveloperWebhook(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const cfg = c.get("config");
  const raw2 = await decodeJson(c.req.raw, cfg.maxBodyBytes, false);
  const parsed = createWebhookSchema.safeParse(raw2);
  if (!parsed.success) throw badRequest("Invalid webhook payload.");
  try {
    validateOutboundUrl(parsed.data.url, cfg.env === "production");
  } catch (err) {
    throw validationError("Invalid webhook URL.", [
      { field: "url", code: "INVALID_URL", message: err instanceof Error ? err.message : "invalid URL" }
    ]);
  }
  for (const ev of parsed.data.events) {
    if (!ALLOWED_WEBHOOK_EVENTS.has(ev)) {
      throw validationError("Unsupported webhook event.", [
        { field: "events", code: "INVALID_OPTION", message: ev }
      ]);
    }
  }
  const workspaceId = (c.req.header("x-org-id") ?? "").trim();
  const created = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.createDeveloperWebhook(
      tx,
      identity.clerkUserId,
      workspaceId,
      parsed.data.url.trim(),
      parsed.data.events
    )
  );
  return writeJson(c, 201, created);
}
__name(handleCreateDeveloperWebhook, "handleCreateDeveloperWebhook");
async function handleDeleteDeveloperWebhook(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const webhookId = (c.req.param("webhookId") ?? "").trim();
  await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.deleteDeveloperWebhook(tx, identity.clerkUserId, webhookId)
  );
  return writeNoContent(c);
}
__name(handleDeleteDeveloperWebhook, "handleDeleteDeveloperWebhook");
async function handleResolveCustomDomain(c) {
  const domain = (c.req.query("domain") ?? "").trim().toLowerCase();
  if (!domain) throw badRequest("domain query parameter is required.");
  const cached = await readEdgeCacheJson("cdom", domain);
  if (cached) {
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return writeJson(c, 200, cached);
  }
  const flipbookId = await platformRepo.resolveCustomDomain(c.get("getSql")(), domain);
  if (!flipbookId) throw notFound("Custom domain not mapped.");
  const payload = { domain, flipbookId };
  scheduleBackground(c, writeEdgeCacheJson("cdom", domain, payload, 60, 300));
  c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  return writeJson(c, 200, payload);
}
__name(handleResolveCustomDomain, "handleResolveCustomDomain");
async function handleAddCustomDomain(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const raw2 = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const parsed = addDomainSchema.safeParse(raw2);
  if (!parsed.success) throw badRequest("domain and flipbookId are required.");
  const dom = parsed.data.domain.trim().toLowerCase();
  const rec = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo2.verifyOwnerId(tx, parsed.data.flipbookId, identity.clerkUserId);
    return platformRepo.addCustomDomain(tx, identity.clerkUserId, bookId, dom);
  });
  scheduleBackground(c, deleteEdgeCacheKey("cdom", dom));
  return writeJson(c, 201, rec);
}
__name(handleAddCustomDomain, "handleAddCustomDomain");
async function handleListFlipbookCustomDomains(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const idOrSlug = (c.req.param("id") ?? "").trim();
  const domains = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    const bookId = await flipbookRepo2.verifyOwnerId(tx, idOrSlug, identity.clerkUserId);
    return platformRepo.listFlipbookCustomDomains(tx, identity.clerkUserId, bookId);
  });
  return writeJson(c, 200, { domains });
}
__name(handleListFlipbookCustomDomains, "handleListFlipbookCustomDomains");
async function handleGetCustomDomainStatus(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const domain = (c.req.param("domain") ?? "").trim().toLowerCase();
  const rec = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.getCustomDomainStatus(tx, identity.clerkUserId, domain)
  );
  return writeJson(c, 200, rec);
}
__name(handleGetCustomDomainStatus, "handleGetCustomDomainStatus");
async function handleDeleteCustomDomain(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const domain = (c.req.param("domain") ?? "").trim().toLowerCase();
  await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.deleteCustomDomain(tx, identity.clerkUserId, domain)
  );
  scheduleBackground(c, deleteEdgeCacheKey("cdom", domain));
  return writeNoContent(c);
}
__name(handleDeleteCustomDomain, "handleDeleteCustomDomain");
function handleGetBillingPlans(c) {
  c.header("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
  return writeJson(c, 200, {
    plans: [
      {
        slug: "free",
        plan: "free",
        name: "Free",
        tagline: "Try interactive 3D flipbooks",
        badgeText: null,
        isPopular: false,
        isActive: true,
        sortOrder: 1,
        currency: "INR",
        monthlyPricePaise: 0,
        annualPricePaise: 0,
        annualDiscountPct: 0,
        priceMonthly: 0,
        priceAnnual: 0,
        priceInrMonthly: 0,
        priceInrAnnual: 0,
        defaultPaidRole: "viewer",
        allowedRoles: ["viewer"],
        maxEbooksLifetime: 3,
        maxEbooksTotal: 3,
        canShareLinks: false,
        dailyShareLimit: 0,
        storageLimitMb: 1024,
        storageGb: 1,
        canCreateOrgs: false,
        removeWatermark: false,
        customBranding: false,
        passwordProtect: false,
        readerTelemetry: false,
        features: [
          { key: "ebooks", category: "Creation & Storage", label: "3 lifetime flipbooks", detail: "Organize publications in up to 3-level folders and color categories", included: true },
          { key: "storage", category: "Creation & Storage", label: "1 GB Cloudflare R2 storage", detail: "Encrypted cloud hosting for PDFs, covers, and page renders", included: true },
          { key: "reader", category: "Creation & Storage", label: "Interactive 3D page-flip reader", detail: "Single/double spread layout, thumbnail rail, zoom & fullscreen", included: true },
          { key: "sharing", category: "Sharing & Security", label: "External share links & QR codes", detail: "Requires Standard or Enterprise plan", included: false },
          { key: "watermark", category: "Branding & Analytics", label: "Flipverse branding badge shown", detail: "White-label watermark removal unlocks on Standard", included: false },
          { key: "analytics", category: "Branding & Analytics", label: "Reader analytics & telemetry", detail: "Track views, page turns, downloads & devices on Standard+", included: false },
          { key: "orgs", category: "Teams & Platform", label: "Organizations, RBAC & embed domain locks", detail: "Multi-member teams, roles & CSP locks on Enterprise", included: false }
        ]
      },
      {
        slug: "standard",
        plan: "standard",
        name: "Standard",
        tagline: "For creators, educators & growing publishers",
        badgeText: "Most Popular",
        isPopular: true,
        popular: true,
        isActive: true,
        sortOrder: 2,
        currency: "INR",
        monthlyPricePaise: 99900,
        annualPricePaise: 959e3,
        annualDiscountPct: 20,
        priceMonthly: 19,
        priceAnnual: 15,
        priceInrMonthly: 999,
        priceInrAnnual: 9590,
        defaultPaidRole: "editor",
        allowedRoles: ["editor", "viewer"],
        maxEbooksLifetime: null,
        maxEbooksTotal: null,
        canShareLinks: true,
        dailyShareLimit: STANDARD_DAILY_SHARE_LIMIT,
        storageLimitMb: 25600,
        storageGb: 25,
        canCreateOrgs: false,
        removeWatermark: true,
        customBranding: true,
        passwordProtect: true,
        readerTelemetry: true,
        features: [
          { key: "ebooks", category: "Creation & Storage", label: "Unlimited flipbooks & folders", detail: "No lifetime creation limit across nested folders & categories", included: true },
          { key: "storage", category: "Creation & Storage", label: "25 GB Cloudflare R2 storage", detail: "High-speed global R2 storage for PDFs, audio & custom assets", included: true },
          { key: "studio", category: "Creation & Storage", label: "Full Editor Studio & hotspots", detail: "Page spreads, video/audio/link hotspots, backgrounds & TOC", included: true },
          { key: "sharing", category: "Sharing & Security", label: "200 share link creations / UTC day", detail: "Quota-free edits, token rotation, invite updates & revocations", included: true },
          { key: "security", category: "Sharing & Security", label: "Passcode lock, invite-only & expiry", detail: "6+ char passcodes, email allowlists, max views, download & print gates", included: true },
          { key: "qr_embed", category: "Sharing & Security", label: "Branded QR codes, chapters & embeds", detail: "Export PNG/SVG QR codes, share chapter page ranges & responsive iframes", included: true },
          { key: "branding", category: "Branding & Analytics", label: "Remove watermark & custom branding", detail: "Custom logo, clickable link URL, backdrop gradients & background audio", included: true },
          { key: "analytics", category: "Branding & Analytics", label: "Full reader telemetry & analytics", detail: "Track views, page turns, downloads, prints & desktop/mobile breakdown", included: true },
          { key: "ai_assist", category: "Branding & Analytics", label: "Workers AI summary & reader Q&A", detail: "Optional AI reader assistant with instant publish-level toggle", included: true },
          { key: "api", category: "Teams & Platform", label: "Personal API keys & webhooks", detail: "Automate flipbook reads, writes & event webhooks", included: true },
          { key: "orgs", category: "Teams & Platform", label: "Organization workspaces & domain locking", detail: "Requires Enterprise plan for teams, org-only links & CSP allowlists", included: false }
        ]
      },
      {
        slug: "enterprise",
        plan: "enterprise",
        name: "Enterprise",
        tagline: "Scale with multi-member organizations, domain locking & governance",
        badgeText: null,
        isPopular: false,
        isActive: true,
        sortOrder: 3,
        currency: "INR",
        monthlyPricePaise: 299900,
        annualPricePaise: 2879e3,
        annualDiscountPct: 20,
        priceMonthly: 49,
        priceAnnual: 39,
        priceInrMonthly: 2999,
        priceInrAnnual: 28790,
        defaultPaidRole: "admin",
        allowedRoles: ["admin", "editor", "viewer"],
        maxEbooksLifetime: null,
        maxEbooksTotal: null,
        canShareLinks: true,
        dailyShareLimit: null,
        storageLimitMb: 256e3,
        storageGb: 250,
        canCreateOrgs: true,
        removeWatermark: true,
        customBranding: true,
        passwordProtect: true,
        readerTelemetry: true,
        features: [
          { key: "ebooks", category: "Creation & Storage", label: "Unlimited flipbooks, chapters & media", detail: "Everything in Standard across personal & organization workspaces", included: true },
          { key: "storage", category: "Creation & Storage", label: "250 GB Cloudflare R2 storage", detail: "10x expanded storage capacity for large multi-team catalogs", included: true },
          { key: "sharing", category: "Sharing & Security", label: "Unlimited share links & QR actions", detail: "Zero daily creation limits for books, chapters & folders", included: true },
          { key: "org_only", category: "Sharing & Security", label: "Org-only links & embed domain lock", detail: "Gate access to Clerk org members & lock iframes via CSP frame-ancestors", included: true },
          { key: "domains", category: "Branding & Analytics", label: "Custom reader domains (CNAME)", detail: "Host branded flipbooks directly under your organization domain", included: true },
          { key: "leads", category: "Branding & Analytics", label: "Interactive lead capture & telemetry", detail: "Collect reader leads, view full analytics & trigger GDPR data exports", included: true },
          { key: "teams", category: "Teams & Platform", label: "Organizations & Admin/Editor/Viewer RBAC", detail: "Invite members, assign roles, enforce seat caps & transfer admin ownership", included: true },
          { key: "audit", category: "Teams & Platform", label: "Organization audit logs & API webhooks", detail: "Track member invitations, role changes & developer automation", included: true }
        ]
      }
    ]
  });
}
__name(handleGetBillingPlans, "handleGetBillingPlans");
async function handleGetBillingOverview(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const overview = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.getBillingOverview(tx, identity.clerkUserId)
  );
  return writeJson(c, 200, {
    plan: overview.plan,
    billingStatus: overview.billingStatus,
    billingCycle: overview.billingCycle,
    subscription: overview.subscription,
    payments: [],
    razorpayKeyId: c.get("config").razorpayKeyId,
    quotas: {
      ebooksGeneratedCount: overview.ebooksCount,
      maxLifetimeEbooks: overview.maxLifetimeEbooks,
      dailySharesUsed: overview.dailySharesUsed,
      dailyShareLimit: overview.dailyShareLimit,
      storageUsedBytes: overview.storageBytes,
      storageLimitBytes: overview.storageLimitBytes
    }
  });
}
__name(handleGetBillingOverview, "handleGetBillingOverview");
async function createRazorpaySubscription(c, plan, interval, userId, email, name) {
  const cfg = c.get("config");
  if (!cfg.razorpayKeyId || !cfg.razorpayKeySecret) {
    throw serviceUnavailable("Razorpay billing is not configured.");
  }
  const razorpayPlanId = await withWorkspaceTx(
    c.get("getSql")(),
    { userId },
    (tx) => platformRepo.getRazorpayPlanId(tx, plan, interval)
  );
  if (!razorpayPlanId) {
    throw serviceUnavailable(`Razorpay plan ID is not configured for ${plan} (${interval}).`);
  }
  const res = await fetch("https://api.razorpay.com/v1/subscriptions", {
    method: "POST",
    headers: {
      Authorization: buildRazorpayAuthHeader(cfg.razorpayKeyId, cfg.razorpayKeySecret),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      plan_id: razorpayPlanId,
      total_count: interval === "annual" ? 10 : 120,
      customer_notify: 1,
      notes: { userId, plan, interval }
    })
  });
  if (!res.ok) {
    throw new AppError({
      status: 502,
      code: ErrorCodes.ServiceUnavailable,
      message: "Failed to create Razorpay subscription."
    });
  }
  const created = await res.json();
  await withWorkspaceTx(
    c.get("getSql")(),
    { userId },
    (tx) => platformRepo.recordSubscription(tx, {
      userId,
      planTier: plan,
      interval: interval === "annual" ? "year" : "month",
      status: "created",
      razorpaySubscriptionId: created.id
    })
  );
  return {
    subscriptionId: created.id,
    keyId: cfg.razorpayKeyId,
    shortUrl: created.short_url ?? null,
    plan,
    interval,
    userEmail: email,
    userName: name
  };
}
__name(createRazorpaySubscription, "createRazorpaySubscription");
async function handleBillingSubscribe(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const raw2 = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, false);
  const parsed = billingPlanSchema.safeParse(raw2);
  if (!parsed.success) throw badRequest("Invalid subscription plan or interval.");
  const result = await createRazorpaySubscription(
    c,
    parsed.data.plan,
    parsed.data.interval,
    identity.clerkUserId,
    identity.email,
    identity.name
  );
  return writeJson(c, 201, result);
}
__name(handleBillingSubscribe, "handleBillingSubscribe");
async function handleBillingVerify(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const cfg = c.get("config");
  const raw2 = await decodeJson(c.req.raw, cfg.maxBodyBytes, false);
  const parsed = billingVerifySchema.safeParse(raw2);
  if (!parsed.success) throw badRequest("Missing Razorpay verification fields.");
  if (!cfg.razorpayKeySecret) {
    throw serviceUnavailable("Razorpay secret is not configured.");
  }
  const expected = await hmacSignHex(
    `${parsed.data.razorpay_payment_id}|${parsed.data.razorpay_subscription_id}`,
    cfg.razorpayKeySecret
  );
  if (!constantTimeEqual(expected, parsed.data.razorpay_signature)) {
    throw badRequest("Invalid Razorpay payment signature.");
  }
  let plan = "standard";
  let role = defaultRoleForPlan(plan);
  await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    const active = await platformRepo.getActiveSubscription(tx, identity.clerkUserId);
    if (active && active.razorpaySubscriptionId === parsed.data.razorpay_subscription_id) {
      plan = active.planTier;
    }
    role = defaultRoleForPlan(plan);
    await platformRepo.updatePlanFromSubscription(
      tx,
      identity.clerkUserId,
      parsed.data.razorpay_subscription_id,
      plan,
      role,
      "active"
    );
  });
  scheduleBackground(c, invalidateUserAuthCache(c.env.CACHE_KV, identity.clerkUserId));
  return writeJson(c, 200, {
    verified: true,
    plan,
    role,
    billingStatus: "active",
    subscriptionId: parsed.data.razorpay_subscription_id
  });
}
__name(handleBillingVerify, "handleBillingVerify");
async function handleBillingChangePlan(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const cfg = c.get("config");
  const raw2 = await decodeJson(c.req.raw, cfg.maxBodyBytes, false);
  const parsed = billingPlanSchema.safeParse(raw2);
  if (!parsed.success) throw badRequest("Invalid plan or interval.");
  const active = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.getActiveSubscription(tx, identity.clerkUserId)
  );
  if (!active || !active.razorpaySubscriptionId || !cfg.razorpayKeyId || !cfg.razorpayKeySecret) {
    const checkout = await createRazorpaySubscription(
      c,
      parsed.data.plan,
      parsed.data.interval,
      identity.clerkUserId,
      identity.email,
      identity.name
    );
    return writeJson(c, 200, {
      mode: "checkout_required",
      reason: "no_active_subscription",
      checkout
    });
  }
  const nextRazorpayPlanId = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.getRazorpayPlanId(tx, parsed.data.plan, parsed.data.interval)
  );
  if (!nextRazorpayPlanId) {
    throw serviceUnavailable(`Razorpay plan ID is not configured for ${parsed.data.plan}.`);
  }
  const res = await fetch(`https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(active.razorpaySubscriptionId)}`, {
    method: "PATCH",
    headers: {
      Authorization: buildRazorpayAuthHeader(cfg.razorpayKeyId, cfg.razorpayKeySecret),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ plan_id: nextRazorpayPlanId, schedule_change_at: "now" })
  });
  if (!res.ok) {
    const checkout = await createRazorpaySubscription(
      c,
      parsed.data.plan,
      parsed.data.interval,
      identity.clerkUserId,
      identity.email,
      identity.name
    );
    return writeJson(c, 200, {
      mode: "checkout_required",
      reason: "razorpay_update_failed",
      checkout
    });
  }
  const role = defaultRoleForPlan(parsed.data.plan);
  await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.updatePlanFromSubscription(
      tx,
      identity.clerkUserId,
      active.razorpaySubscriptionId,
      parsed.data.plan,
      role,
      "active"
    )
  );
  scheduleBackground(c, invalidateUserAuthCache(c.env.CACHE_KV, identity.clerkUserId));
  return writeJson(c, 200, {
    mode: "updated",
    plan: parsed.data.plan,
    role,
    subscriptionId: active.razorpaySubscriptionId
  });
}
__name(handleBillingChangePlan, "handleBillingChangePlan");
async function handleBillingCancel(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const cfg = c.get("config");
  const raw2 = await decodeJson(c.req.raw, cfg.maxBodyBytes, true);
  const parsed = billingCancelSchema.safeParse(raw2);
  const cancelAtCycleEnd = parsed.success ? parsed.data.cancelAtCycleEnd : true;
  const active = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.getActiveSubscription(tx, identity.clerkUserId)
  );
  if (active?.razorpaySubscriptionId && cfg.razorpayKeyId && cfg.razorpayKeySecret) {
    const res = await fetch(
      `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(active.razorpaySubscriptionId)}/cancel`,
      {
        method: "POST",
        headers: {
          Authorization: buildRazorpayAuthHeader(cfg.razorpayKeyId, cfg.razorpayKeySecret),
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ cancel_at_cycle_end: cancelAtCycleEnd ? 1 : 0 })
      }
    );
    if (!res.ok) {
      throw new AppError({
        status: 502,
        code: ErrorCodes.ServiceUnavailable,
        message: "Failed to cancel Razorpay subscription."
      });
    }
  }
  await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId },
    (tx) => platformRepo.markSubscriptionCancelled(
      tx,
      identity.clerkUserId,
      active?.razorpaySubscriptionId ?? null,
      !cancelAtCycleEnd
    )
  );
  scheduleBackground(c, invalidateUserAuthCache(c.env.CACHE_KV, identity.clerkUserId));
  const nextPlan = cancelAtCycleEnd && active ? active.planTier : "free";
  return writeJson(c, 200, {
    cancelled: true,
    cancelAtCycleEnd,
    plan: nextPlan,
    role: defaultRoleForPlan(nextPlan),
    billingStatus: "cancelled"
  });
}
__name(handleBillingCancel, "handleBillingCancel");

// node_modules/aws4fetch/dist/aws4fetch.esm.mjs
var encoder2 = new TextEncoder();
var HOST_SERVICES = {
  appstream2: "appstream",
  cloudhsmv2: "cloudhsm",
  email: "ses",
  marketplace: "aws-marketplace",
  mobile: "AWSMobileHubService",
  pinpoint: "mobiletargeting",
  queue: "sqs",
  "git-codecommit": "codecommit",
  "mturk-requester-sandbox": "mturk-requester",
  "personalize-runtime": "personalize"
};
var UNSIGNABLE_HEADERS = /* @__PURE__ */ new Set([
  "authorization",
  "content-type",
  "content-length",
  "user-agent",
  "presigned-expires",
  "expect",
  "x-amzn-trace-id",
  "range",
  "connection"
]);
var AwsClient = class {
  static {
    __name(this, "AwsClient");
  }
  constructor({ accessKeyId, secretAccessKey, sessionToken, service, region, cache: cache2, retries, initRetryMs }) {
    if (accessKeyId == null) throw new TypeError("accessKeyId is a required option");
    if (secretAccessKey == null) throw new TypeError("secretAccessKey is a required option");
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.sessionToken = sessionToken;
    this.service = service;
    this.region = region;
    this.cache = cache2 || /* @__PURE__ */ new Map();
    this.retries = retries != null ? retries : 10;
    this.initRetryMs = initRetryMs || 50;
  }
  async sign(input, init) {
    if (input instanceof Request) {
      const { method, url, headers, body } = input;
      init = Object.assign({ method, url, headers }, init);
      if (init.body == null && headers.has("Content-Type")) {
        init.body = body != null && headers.has("X-Amz-Content-Sha256") ? body : await input.clone().arrayBuffer();
      }
      input = url;
    }
    const signer = new AwsV4Signer(Object.assign({ url: input.toString() }, init, this, init && init.aws));
    const signed = Object.assign({}, init, await signer.sign());
    delete signed.aws;
    try {
      return new Request(signed.url.toString(), signed);
    } catch (e) {
      if (e instanceof TypeError) {
        return new Request(signed.url.toString(), Object.assign({ duplex: "half" }, signed));
      }
      throw e;
    }
  }
  async fetch(input, init) {
    for (let i = 0; i <= this.retries; i++) {
      const fetched = fetch(await this.sign(input, init));
      if (i === this.retries) {
        return fetched;
      }
      const res = await fetched;
      if (res.status < 500 && res.status !== 429) {
        return res;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.random() * this.initRetryMs * Math.pow(2, i)));
    }
    throw new Error("An unknown error occurred, ensure retries is not negative");
  }
};
var AwsV4Signer = class {
  static {
    __name(this, "AwsV4Signer");
  }
  constructor({ method, url, headers, body, accessKeyId, secretAccessKey, sessionToken, service, region, cache: cache2, datetime, signQuery, appendSessionToken, allHeaders, singleEncode }) {
    if (url == null) throw new TypeError("url is a required option");
    if (accessKeyId == null) throw new TypeError("accessKeyId is a required option");
    if (secretAccessKey == null) throw new TypeError("secretAccessKey is a required option");
    this.method = method || (body ? "POST" : "GET");
    this.url = new URL(url);
    this.headers = new Headers(headers || {});
    this.body = body;
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.sessionToken = sessionToken;
    let guessedService, guessedRegion;
    if (!service || !region) {
      [guessedService, guessedRegion] = guessServiceRegion(this.url, this.headers);
    }
    this.service = service || guessedService || "";
    this.region = region || guessedRegion || "us-east-1";
    this.cache = cache2 || /* @__PURE__ */ new Map();
    this.datetime = datetime || (/* @__PURE__ */ new Date()).toISOString().replace(/[:-]|\.\d{3}/g, "");
    this.signQuery = signQuery;
    this.appendSessionToken = appendSessionToken || this.service === "iotdevicegateway";
    this.headers.delete("Host");
    if (this.service === "s3" && !this.signQuery && !this.headers.has("X-Amz-Content-Sha256")) {
      this.headers.set("X-Amz-Content-Sha256", "UNSIGNED-PAYLOAD");
    }
    const params = this.signQuery ? this.url.searchParams : this.headers;
    params.set("X-Amz-Date", this.datetime);
    if (this.sessionToken && !this.appendSessionToken) {
      params.set("X-Amz-Security-Token", this.sessionToken);
    }
    this.signableHeaders = ["host", ...this.headers.keys()].filter((header) => allHeaders || !UNSIGNABLE_HEADERS.has(header)).sort();
    this.signedHeaders = this.signableHeaders.join(";");
    this.canonicalHeaders = this.signableHeaders.map((header) => header + ":" + (header === "host" ? this.url.host : (this.headers.get(header) || "").replace(/\s+/g, " "))).join("\n");
    this.credentialString = [this.datetime.slice(0, 8), this.region, this.service, "aws4_request"].join("/");
    if (this.signQuery) {
      if (this.service === "s3" && !params.has("X-Amz-Expires")) {
        params.set("X-Amz-Expires", "86400");
      }
      params.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
      params.set("X-Amz-Credential", this.accessKeyId + "/" + this.credentialString);
      params.set("X-Amz-SignedHeaders", this.signedHeaders);
    }
    if (this.service === "s3") {
      try {
        this.encodedPath = decodeURIComponent(this.url.pathname.replace(/\+/g, " "));
      } catch (e) {
        this.encodedPath = this.url.pathname;
      }
    } else {
      this.encodedPath = this.url.pathname.replace(/\/+/g, "/");
    }
    if (!singleEncode) {
      this.encodedPath = encodeURIComponent(this.encodedPath).replace(/%2F/g, "/");
    }
    this.encodedPath = encodeRfc3986(this.encodedPath);
    const seenKeys = /* @__PURE__ */ new Set();
    this.encodedSearch = [...this.url.searchParams].filter(([k]) => {
      if (!k) return false;
      if (this.service === "s3") {
        if (seenKeys.has(k)) return false;
        seenKeys.add(k);
      }
      return true;
    }).map((pair) => pair.map((p) => encodeRfc3986(encodeURIComponent(p)))).sort(([k1, v1], [k2, v2]) => k1 < k2 ? -1 : k1 > k2 ? 1 : v1 < v2 ? -1 : v1 > v2 ? 1 : 0).map((pair) => pair.join("=")).join("&");
  }
  async sign() {
    if (this.signQuery) {
      this.url.searchParams.set("X-Amz-Signature", await this.signature());
      if (this.sessionToken && this.appendSessionToken) {
        this.url.searchParams.set("X-Amz-Security-Token", this.sessionToken);
      }
    } else {
      this.headers.set("Authorization", await this.authHeader());
    }
    return {
      method: this.method,
      url: this.url,
      headers: this.headers,
      body: this.body
    };
  }
  async authHeader() {
    return [
      "AWS4-HMAC-SHA256 Credential=" + this.accessKeyId + "/" + this.credentialString,
      "SignedHeaders=" + this.signedHeaders,
      "Signature=" + await this.signature()
    ].join(", ");
  }
  async signature() {
    const date = this.datetime.slice(0, 8);
    const cacheKey = [this.secretAccessKey, date, this.region, this.service].join();
    let kCredentials = this.cache.get(cacheKey);
    if (!kCredentials) {
      const kDate = await hmac3("AWS4" + this.secretAccessKey, date);
      const kRegion = await hmac3(kDate, this.region);
      const kService = await hmac3(kRegion, this.service);
      kCredentials = await hmac3(kService, "aws4_request");
      this.cache.set(cacheKey, kCredentials);
    }
    return buf2hex(await hmac3(kCredentials, await this.stringToSign()));
  }
  async stringToSign() {
    return [
      "AWS4-HMAC-SHA256",
      this.datetime,
      this.credentialString,
      buf2hex(await hash(await this.canonicalString()))
    ].join("\n");
  }
  async canonicalString() {
    return [
      this.method.toUpperCase(),
      this.encodedPath,
      this.encodedSearch,
      this.canonicalHeaders + "\n",
      this.signedHeaders,
      await this.hexBodyHash()
    ].join("\n");
  }
  async hexBodyHash() {
    let hashHeader = this.headers.get("X-Amz-Content-Sha256") || (this.service === "s3" && this.signQuery ? "UNSIGNED-PAYLOAD" : null);
    if (hashHeader == null) {
      if (this.body && typeof this.body !== "string" && !("byteLength" in this.body)) {
        throw new Error("body must be a string, ArrayBuffer or ArrayBufferView, unless you include the X-Amz-Content-Sha256 header");
      }
      hashHeader = buf2hex(await hash(this.body || ""));
    }
    return hashHeader;
  }
};
async function hmac3(key, string) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    typeof key === "string" ? encoder2.encode(key) : key,
    { name: "HMAC", hash: { name: "SHA-256" } },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", cryptoKey, encoder2.encode(string));
}
__name(hmac3, "hmac");
async function hash(content) {
  return crypto.subtle.digest("SHA-256", typeof content === "string" ? encoder2.encode(content) : content);
}
__name(hash, "hash");
var HEX_CHARS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "a", "b", "c", "d", "e", "f"];
function buf2hex(arrayBuffer) {
  const buffer2 = new Uint8Array(arrayBuffer);
  let out = "";
  for (let idx = 0; idx < buffer2.length; idx++) {
    const n = buffer2[idx];
    out += HEX_CHARS[n >>> 4 & 15];
    out += HEX_CHARS[n & 15];
  }
  return out;
}
__name(buf2hex, "buf2hex");
function encodeRfc3986(urlEncodedStr) {
  return urlEncodedStr.replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}
__name(encodeRfc3986, "encodeRfc3986");
function guessServiceRegion(url, headers) {
  const { hostname, pathname } = url;
  if (hostname.endsWith(".on.aws")) {
    const match3 = hostname.match(/^[^.]{1,63}\.lambda-url\.([^.]{1,63})\.on\.aws$/);
    return match3 != null ? ["lambda", match3[1] || ""] : ["", ""];
  }
  if (hostname.endsWith(".r2.cloudflarestorage.com")) {
    return ["s3", "auto"];
  }
  if (hostname.endsWith(".backblazeb2.com")) {
    const match3 = hostname.match(/^(?:[^.]{1,63}\.)?s3\.([^.]{1,63})\.backblazeb2\.com$/);
    return match3 != null ? ["s3", match3[1] || ""] : ["", ""];
  }
  const match2 = hostname.replace("dualstack.", "").match(/([^.]{1,63})\.(?:([^.]{0,63})\.)?amazonaws\.com(?:\.cn)?$/);
  let service = match2 && match2[1] || "";
  let region = match2 && match2[2];
  if (region === "us-gov") {
    region = "us-gov-west-1";
  } else if (region === "s3" || region === "s3-accelerate") {
    region = "us-east-1";
    service = "s3";
  } else if (service === "iot") {
    if (hostname.startsWith("iot.")) {
      service = "execute-api";
    } else if (hostname.startsWith("data.jobs.iot.")) {
      service = "iot-jobs-data";
    } else {
      service = pathname === "/mqtt" ? "iotdevicegateway" : "iotdata";
    }
  } else if (service === "autoscaling") {
    const targetPrefix = (headers.get("X-Amz-Target") || "").split(".")[0];
    if (targetPrefix === "AnyScaleFrontendService") {
      service = "application-autoscaling";
    } else if (targetPrefix === "AnyScaleScalingPlannerFrontendService") {
      service = "autoscaling-plans";
    }
  } else if (region == null && service.startsWith("s3-")) {
    region = service.slice(3).replace(/^fips-|^external-1/, "");
    service = "s3";
  } else if (service.endsWith("-fips")) {
    service = service.slice(0, -5);
  } else if (region && /-\d$/.test(service) && !/-\d$/.test(region)) {
    [service, region] = [region, service];
  }
  return [HOST_SERVICES[service] || service, region || ""];
}
__name(guessServiceRegion, "guessServiceRegion");

// src/platform/r2/presign.ts
var MAX_PRESIGNED_UPLOAD_BYTES = 100 * 1024 * 1024;
var ALLOWED_MIME_TYPES = {
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp"
};
function validateUploadSpec(contentType, sizeBytes) {
  const ext = ALLOWED_MIME_TYPES[contentType];
  if (!ext) {
    throw validationError("Unsupported file content type.", [
      {
        field: "contentType",
        message: "allowed types: application/pdf, image/png, image/jpeg, image/webp"
      }
    ]);
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0 || sizeBytes > MAX_PRESIGNED_UPLOAD_BYTES) {
    throw validationError("File size exceeds allowed limit.", [
      {
        field: "sizeBytes",
        message: `must be between 0 and ${MAX_PRESIGNED_UPLOAD_BYTES} bytes`
      }
    ]);
  }
  return ext;
}
__name(validateUploadSpec, "validateUploadSpec");
var R2Presigner = class {
  static {
    __name(this, "R2Presigner");
  }
  client;
  accountId;
  bucketName;
  publicBaseUrl;
  constructor(cfg) {
    this.accountId = cfg.r2AccountId;
    this.bucketName = cfg.r2BucketName;
    this.publicBaseUrl = cfg.r2PublicBaseUrl;
    this.client = isR2PresignConfigured(cfg) ? new AwsClient({
      accessKeyId: cfg.r2AccessKeyId,
      secretAccessKey: cfg.r2SecretAccessKey,
      service: "s3",
      region: cfg.r2Region || "auto"
    }) : null;
  }
  isConfigured() {
    return this.client !== null;
  }
  publicUrl(key) {
    if (!this.publicBaseUrl) return "";
    return `${this.publicBaseUrl}/${key.replace(/^\/+/, "")}`;
  }
  objectEndpoint(key, ttlSeconds) {
    const cleanKey = key.replace(/^\/+/, "");
    const encodedKey = cleanKey.split("/").map((s) => encodeURIComponent(s)).join("/");
    const url = new URL(
      `https://${this.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(this.bucketName)}/${encodedKey}`
    );
    url.searchParams.set("X-Amz-Expires", String(Math.max(1, Math.min(604800, Math.floor(ttlSeconds)))));
    return url;
  }
  async presignPutObject(key, contentType, sizeBytes, ttlSeconds = 900) {
    if (!this.client) {
      throw new Error("cloudflare R2 presigner is not configured");
    }
    const headers = {
      "Content-Type": contentType
    };
    if (sizeBytes > 0) {
      headers["Content-Length"] = String(sizeBytes);
    }
    const req = await this.client.sign(this.objectEndpoint(key, ttlSeconds).toString(), {
      method: "PUT",
      headers,
      aws: { signQuery: true }
    });
    return req.url;
  }
  async presignGetObject(key, ttlSeconds = 900) {
    if (!this.client) {
      throw new Error("cloudflare R2 presigner is not configured");
    }
    const req = await this.client.sign(this.objectEndpoint(key, ttlSeconds).toString(), {
      method: "GET",
      aws: { signQuery: true }
    });
    return req.url;
  }
};

// src/service/storageService.ts
var StorageService = class {
  static {
    __name(this, "StorageService");
  }
  r2;
  media;
  constructor(r2, media) {
    this.r2 = r2;
    this.media = media;
  }
  async initPresignedUpload(db, params) {
    const ext = validateUploadSpec(params.contentType, params.sizeBytes);
    const key = buildTenantObjectKey(params.workspaceId, params.category, ext);
    const obj = await this.media.createPending(db, {
      workspaceId: params.workspaceId,
      uploadedBy: params.userId,
      objectKey: key,
      contentType: params.contentType,
      sizeBytes: params.sizeBytes
    });
    const ttlSeconds = 600;
    let uploadUrl = "";
    if (this.r2.isPresignConfigured()) {
      try {
        uploadUrl = await this.r2.presignPutObject(key, params.contentType, params.sizeBytes, ttlSeconds);
      } catch (err) {
        throw internalError("Failed to sign R2 upload URL.", err);
      }
    }
    return {
      mediaId: obj.id,
      objectKey: key,
      uploadUrl,
      expiresIn: ttlSeconds,
      maxBytes: MAX_PRESIGNED_UPLOAD_BYTES
    };
  }
  async confirmUpload(db, workspaceId, mediaId) {
    const obj = await this.media.getById(db, workspaceId, mediaId);
    const cleanKey = sanitizeKey(obj.objectKey);
    const expectedPrefix = `tenants/${workspaceId}/`;
    if (!cleanKey.startsWith(expectedPrefix)) {
      throw badRequest("Object key does not belong to the active workspace.");
    }
    let verifiedSize = obj.sizeBytes;
    if (this.r2.hasBucket()) {
      const head = await this.r2.headObject(cleanKey);
      if (!head) {
        throw badRequest("Uploaded object not found in R2 storage.");
      }
      if (head.size > MAX_PRESIGNED_UPLOAD_BYTES) {
        await this.r2.deleteObject(cleanKey);
        throw badRequest("Uploaded object exceeds maximum allowed size.");
      }
      verifiedSize = head.size;
    }
    await this.media.markActive(db, obj.id, verifiedSize);
    return {
      ...obj,
      status: MediaStatuses.Active,
      sizeBytes: verifiedSize
    };
  }
  async presignDownload(db, workspaceId, mediaId) {
    const obj = await this.media.getById(db, workspaceId, mediaId);
    if (!this.r2.isPresignConfigured()) {
      throw serviceUnavailable("Cloudflare R2 is not configured.");
    }
    try {
      return await this.r2.presignGetObject(sanitizeKey(obj.objectKey), 300);
    } catch (err) {
      throw internalError("Failed to sign download URL.", err);
    }
  }
  async deleteMedia(db, workspaceId, mediaId) {
    const obj = await this.media.getById(db, workspaceId, mediaId);
    await this.media.markDeleted(db, workspaceId, mediaId);
    if (this.r2.hasBucket()) {
      await this.r2.deleteObject(sanitizeKey(obj.objectKey)).catch(() => void 0);
    }
  }
};

// src/http/handlers/mediaHandler.ts
var mediaRepo = new MediaRepo();
var presignMediaUploadSchema = external_exports.object({
  workspaceId: external_exports.string().min(1),
  category: external_exports.string().min(1).max(40),
  contentType: external_exports.string().min(1),
  sizeBytes: external_exports.number().finite().min(0)
});
async function handleMediaPresignUpload(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const cfg = c.get("config");
  const req = await decodeAndValidate(c.req.raw, presignMediaUploadSchema, cfg.maxBodyBytes);
  const storageSvc = new StorageService(c.get("r2"), mediaRepo);
  const result = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: req.workspaceId },
    async (tx) => {
      await authorizeWorkspacePermissionDb(tx, req.workspaceId, identity.clerkUserId, Permissions.ResourceWrite);
      return storageSvc.initPresignedUpload(tx, {
        workspaceId: req.workspaceId,
        userId: identity.clerkUserId,
        category: req.category,
        contentType: req.contentType,
        sizeBytes: req.sizeBytes
      });
    }
  );
  return writeJson(c, 200, result);
}
__name(handleMediaPresignUpload, "handleMediaPresignUpload");
async function handleMediaConfirmUpload(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const wsId = (c.req.query("workspaceId") ?? "").trim();
  const mediaId = (c.req.param("mediaId") ?? "").trim();
  const storageSvc = new StorageService(c.get("r2"), mediaRepo);
  const media = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: wsId || void 0 },
    async (tx) => {
      await authorizeWorkspacePermissionDb(tx, wsId, identity.clerkUserId, Permissions.ResourceWrite);
      return storageSvc.confirmUpload(tx, wsId, mediaId);
    }
  );
  return writeJson(c, 200, { media });
}
__name(handleMediaConfirmUpload, "handleMediaConfirmUpload");
async function handleMediaPresignDownload(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const wsId = (c.req.query("workspaceId") ?? "").trim();
  const mediaId = (c.req.param("mediaId") ?? "").trim();
  const storageSvc = new StorageService(c.get("r2"), mediaRepo);
  const downloadUrl = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: wsId || void 0 },
    async (tx) => {
      await authorizeWorkspacePermissionDb(tx, wsId, identity.clerkUserId, Permissions.ResourceRead);
      return storageSvc.presignDownload(tx, wsId, mediaId);
    }
  );
  return writeJson(c, 200, { downloadUrl });
}
__name(handleMediaPresignDownload, "handleMediaPresignDownload");
async function handleMediaDelete(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const wsId = (c.req.query("workspaceId") ?? "").trim();
  const mediaId = (c.req.param("mediaId") ?? "").trim();
  const storageSvc = new StorageService(c.get("r2"), mediaRepo);
  await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: wsId || void 0 },
    async (tx) => {
      await authorizeWorkspacePermissionDb(tx, wsId, identity.clerkUserId, Permissions.ResourceWrite);
      await storageSvc.deleteMedia(tx, wsId, mediaId);
    }
  );
  return writeNoContent(c);
}
__name(handleMediaDelete, "handleMediaDelete");

// src/http/handlers/mediaVaultHandler.ts
var mediaVaultRepo2 = new MediaVaultRepo();
var presignSchema = external_exports.object({
  assetKind: external_exports.string().optional().default(""),
  filename: external_exports.string().optional().default(""),
  mimeType: external_exports.string().optional().default(""),
  sizeBytes: external_exports.number().finite().optional().default(0)
});
var completeSchema = external_exports.object({
  assetKind: external_exports.string().optional().default(""),
  r2Key: external_exports.string().optional().default(""),
  filename: external_exports.string().optional().default(""),
  mimeType: external_exports.string().optional().default(""),
  sizeBytes: external_exports.number().finite().optional().default(0),
  durationMs: external_exports.number().int().nullable().optional(),
  width: external_exports.number().int().nullable().optional(),
  height: external_exports.number().int().nullable().optional()
});
function resolveEffectiveOrgId(c, identity) {
  const hdr = (c.req.header("x-org-id") ?? "").trim();
  if (hdr) return hdr;
  if (isUUID(identity.orgId)) return identity.orgId;
  return "";
}
__name(resolveEffectiveOrgId, "resolveEffectiveOrgId");
async function resolveMediaUrl(r2, r2Key, allowPublic = false) {
  if (!r2Key.trim()) return "";
  if (allowPublic) {
    const pub = r2.publicUrl(r2Key);
    if (pub) return pub;
  }
  if (!r2.isPresignConfigured()) return "";
  try {
    return await r2.presignGetObject(r2Key, allowPublic ? 900 : 300);
  } catch {
    return "";
  }
}
__name(resolveMediaUrl, "resolveMediaUrl");
async function handleMediaVaultList(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = resolveEffectiveOrgId(c, identity);
  const kind = (c.req.query("kind") ?? "").trim().toLowerCase();
  if (kind && !MEDIA_VAULT_SPECS[kind]) {
    throw badRequest("Invalid media asset kind filter.");
  }
  const assets = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, false);
      return mediaVaultRepo2.listByScope(tx, identity.clerkUserId, orgId, kind);
    }
  );
  const r2 = c.get("r2");
  const hydrated = await Promise.all(
    assets.map(async (asset) => ({
      ...asset,
      url: await resolveMediaUrl(r2, asset.r2Key, false)
    }))
  );
  c.header("Cache-Control", "private, no-store");
  return writeJson(c, 200, { assets: hydrated });
}
__name(handleMediaVaultList, "handleMediaVaultList");
async function handleMediaVaultPresign(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const cfg = c.get("config");
  const orgId = resolveEffectiveOrgId(c, identity);
  await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
    }
  );
  if (identity.orgRole.toLowerCase() === "org:viewer" || identity.orgRole.toLowerCase() === "viewer") {
    throw forbidden(ErrorCodes.Forbidden, "Viewers have read-only access.");
  }
  const raw2 = await decodeJson(c.req.raw, cfg.maxBodyBytes, true);
  const parsed = presignSchema.safeParse(raw2);
  const req = parsed.success ? parsed.data : { assetKind: "", filename: "", mimeType: "", sizeBytes: 0 };
  const scopeId = orgId || identity.clerkUserId;
  const spec = validateVaultSpec(req.assetKind, req.mimeType, req.sizeBytes);
  const r2Key = buildVaultKey(scopeId, spec.kind, spec.ext);
  const r2 = c.get("r2");
  const ttlSeconds = 600;
  let uploadUrl = "";
  if (r2.isPresignConfigured()) {
    try {
      uploadUrl = await r2.presignPutObject(r2Key, spec.normalizedMime, req.sizeBytes, ttlSeconds);
    } catch (err) {
      throw internalError("Failed to sign Cloudflare R2 upload URL.", err);
    }
  }
  return writeJson(c, 200, {
    uploadUrl,
    r2Key,
    mimeType: spec.normalizedMime,
    maxBytes: spec.spec.maxBytes,
    expiresIn: ttlSeconds
  });
}
__name(handleMediaVaultPresign, "handleMediaVaultPresign");
async function handleMediaVaultComplete(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const cfg = c.get("config");
  const orgId = resolveEffectiveOrgId(c, identity);
  if (identity.orgRole.toLowerCase() === "org:viewer" || identity.orgRole.toLowerCase() === "viewer") {
    throw forbidden(ErrorCodes.Forbidden, "Viewers have read-only access.");
  }
  const raw2 = await decodeJson(c.req.raw, cfg.maxBodyBytes, true);
  const parsed = completeSchema.safeParse(raw2);
  const req = parsed.success ? parsed.data : { assetKind: "", r2Key: "", filename: "", mimeType: "", sizeBytes: 0 };
  const scopeId = orgId || identity.clerkUserId;
  const spec = validateVaultSpec(req.assetKind, req.mimeType, req.sizeBytes);
  const cleanKey = sanitizeKey(req.r2Key);
  const expectedPrefix = `workspaces/${scopeId}/media/${spec.spec.folder}/`;
  if (!cleanKey.startsWith(expectedPrefix)) {
    throw forbidden(ErrorCodes.Forbidden, "Media key does not belong to the active workspace.");
  }
  const r2 = c.get("r2");
  let verifiedSize = req.sizeBytes;
  let verifiedMime = spec.normalizedMime;
  const asset = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      if (r2.hasBucket()) {
        const head = await r2.headObject(cleanKey);
        if (!head) {
          throw badRequest("Uploaded media object was not found in Cloudflare R2.");
        }
        if (head.size <= 0 || head.size > spec.spec.maxBytes) {
          await r2.deleteObject(cleanKey).catch(() => void 0);
          throw new AppError({
            status: 413,
            code: ErrorCodes.PayloadTooLarge,
            message: "Uploaded media exceeds size limit."
          });
        }
        verifiedSize = head.size;
        const rangeObj = await r2.getObjectRange(cleanKey, "bytes=0-511");
        if (!rangeObj) {
          await r2.deleteObject(cleanKey).catch(() => void 0);
          throw badRequest("Unable to inspect uploaded media header.");
        }
        const headerBytes = new Uint8Array(await rangeObj.arrayBuffer());
        const magic = verifyMagicBytes(spec.kind, headerBytes);
        if (!magic.valid) {
          await r2.deleteObject(cleanKey).catch(() => void 0);
          throw badRequest("File contents failed magic-byte security verification.");
        }
        verifiedMime = magic.detectedMime;
      }
      return mediaVaultRepo2.create(tx, {
        userId: identity.clerkUserId,
        organizationId: orgId && isUUID(orgId) ? orgId : null,
        assetKind: spec.kind,
        r2Key: cleanKey,
        originalFilename: sanitizeFilename(req.filename),
        mimeType: verifiedMime,
        sizeBytes: verifiedSize,
        durationMs: req.durationMs ?? null,
        width: req.width ?? null,
        height: req.height ?? null
      });
    }
  );
  const url = await resolveMediaUrl(r2, asset.r2Key, false);
  c.header("Cache-Control", "private, no-store");
  return writeJson(c, 201, {
    asset: { ...asset, url },
    url
  });
}
__name(handleMediaVaultComplete, "handleMediaVaultComplete");
async function handleMediaVaultDelete(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = resolveEffectiveOrgId(c, identity);
  const assetId = (c.req.param("id") ?? "").trim();
  if (!isUUID(assetId)) {
    throw badRequest("Invalid media asset ID.");
  }
  const deleted = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    async (tx) => {
      await authorizeScope(tx, identity.clerkUserId, orgId, true);
      return mediaVaultRepo2.deleteScoped(tx, assetId, identity.clerkUserId, orgId);
    }
  );
  const r2 = c.get("r2");
  if (r2.hasBucket() && deleted.r2Key) {
    await r2.deleteObject(deleted.r2Key).catch(() => void 0);
  }
  return writeNoContent(c);
}
__name(handleMediaVaultDelete, "handleMediaVaultDelete");

// src/service/turnstileService.ts
async function verifyTurnstileToken(cfg, token, remoteIp) {
  if (!cfg.turnstileSecretKey) {
    if (cfg.env === "production") {
      return { success: false, error: "Turnstile verification is not configured." };
    }
    return { success: true };
  }
  const trimmed = token.trim();
  if (!trimmed) {
    return { success: false, error: "Bot verification token is required." };
  }
  const body = new URLSearchParams();
  body.set("secret", cfg.turnstileSecretKey);
  body.set("response", trimmed);
  if (remoteIp && remoteIp !== "unknown") {
    body.set("remoteip", remoteIp);
  }
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(5e3)
    });
    if (!res.ok) {
      return { success: false, error: "Verification service error." };
    }
    const data = await res.json();
    if (data.success) {
      return { success: true };
    }
    const codes = Array.isArray(data["error-codes"]) ? data["error-codes"].join(", ") : "";
    return { success: false, error: codes || "Bot verification failed." };
  } catch {
    return { success: false, error: "Verification service error." };
  }
}
__name(verifyTurnstileToken, "verifyTurnstileToken");

// src/http/middleware/rateLimit.ts
function resolveClientKey(c) {
  const identity = c.get("identity");
  if (identity?.clerkUserId) return `u:${identity.clerkUserId}`;
  return `ip:${getClientIp(c.req.raw.headers, c.get("config").env === "production")}`;
}
__name(resolveClientKey, "resolveClientKey");
function createRateLimitMiddleware(kind, fallbackLimit, windowSeconds) {
  return async (c, next) => {
    const binding = kind === "std" ? c.env.RATE_LIMITER_STD : c.env.RATE_LIMITER_SENSITIVE;
    if (binding) {
      const key = `${kind}:${resolveClientKey(c)}`;
      const res = await binding.limit({ key });
      c.header("X-RateLimit-Limit", String(fallbackLimit));
      if (!res.success) {
        return writeError(c, rateLimited(windowSeconds, "Too many requests. Please slow down."));
      }
    }
    await next();
  };
}
__name(createRateLimitMiddleware, "createRateLimitMiddleware");
async function checkKvLockout(kv, key, maxAttempts = 5) {
  if (!kv) return { locked: false, attempts: 0 };
  const raw2 = await kv.get(key);
  const attempts = raw2 ? Number.parseInt(raw2, 10) : 0;
  const safeAttempts = Number.isFinite(attempts) ? attempts : 0;
  return { locked: safeAttempts >= maxAttempts, attempts: safeAttempts };
}
__name(checkKvLockout, "checkKvLockout");
async function recordKvLockoutFailure(kv, key, windowSeconds = 900) {
  if (!kv) return 0;
  const raw2 = await kv.get(key);
  const current = raw2 ? Number.parseInt(raw2, 10) : 0;
  const next = (Number.isFinite(current) ? current : 0) + 1;
  await kv.put(key, String(next), { expirationTtl: windowSeconds });
  return next;
}
__name(recordKvLockoutFailure, "recordKvLockoutFailure");
async function clearKvLockout(kv, key) {
  if (!kv) return;
  await kv.delete(key);
}
__name(clearKvLockout, "clearKvLockout");

// src/http/handlers/sharingHandler.ts
var sharingRepo = new SharingRepo();
var createShareSchema = external_exports.object({
  resourceType: external_exports.string().optional().default("ebook"),
  resourceId: external_exports.string().optional().default(""),
  label: external_exports.string().optional().default(""),
  accessMode: external_exports.string().optional().default("public"),
  passcode: external_exports.string().optional().default(""),
  allowDownload: external_exports.boolean().optional().default(true),
  allowPrint: external_exports.boolean().optional().default(true),
  allowEmbed: external_exports.boolean().optional().default(false),
  allowedEmbedOrigins: external_exports.array(external_exports.string()).optional(),
  includeSubfolders: external_exports.boolean().optional().default(false),
  chapterStartPage: external_exports.number().int().nullable().optional(),
  chapterEndPage: external_exports.number().int().nullable().optional(),
  allowedEmails: external_exports.array(external_exports.string()).optional(),
  expiresInHours: external_exports.number().int().nullable().optional(),
  maxViews: external_exports.number().int().nullable().optional()
});
var updateShareSchema = external_exports.object({
  label: external_exports.string().optional(),
  accessMode: external_exports.string().optional(),
  passcode: external_exports.string().optional(),
  allowDownload: external_exports.boolean().optional(),
  allowPrint: external_exports.boolean().optional(),
  allowEmbed: external_exports.boolean().optional(),
  allowedEmbedOrigins: external_exports.array(external_exports.string()).optional(),
  allowedEmails: external_exports.array(external_exports.string()).optional(),
  includeSubfolders: external_exports.boolean().optional(),
  expiresInHours: external_exports.number().int().nullable().optional(),
  maxViews: external_exports.number().int().nullable().optional()
});
function shareCacheKey(token) {
  return `cache:share:${token}`;
}
__name(shareCacheKey, "shareCacheKey");
function passcodeLockoutKey(c, target) {
  return `lockout:passcode:${getClientIp(c.req.raw.headers, c.get("config").env === "production")}:${target}`;
}
__name(passcodeLockoutKey, "passcodeLockoutKey");
async function computePasscodeFingerprint(passcodeHash) {
  if (!passcodeHash) return "none";
  const digest = await sha256Hex(passcodeHash);
  return digest.slice(0, 16);
}
__name(computePasscodeFingerprint, "computePasscodeFingerprint");
async function signUnlockCookieValue(secret, token, passcodeHash = "", isProduction = false) {
  if (!secret && isProduction) {
    throw new AppError({
      status: 500,
      code: ErrorCodes.Internal,
      message: "Share cookie signing secret is not configured."
    });
  }
  const effectiveSecret = secret || "dev-ephemeral-share-secret";
  const fingerprint = await computePasscodeFingerprint(passcodeHash);
  return hmacSignBase64Url(`share:${token}:${fingerprint}`, effectiveSecret);
}
__name(signUnlockCookieValue, "signUnlockCookieValue");
function readCookie(headers, name) {
  const raw2 = headers.get("cookie") ?? "";
  for (const part of raw2.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      return part.slice(eq + 1).trim();
    }
  }
  return "";
}
__name(readCookie, "readCookie");
async function hasValidUnlockCookie(c, token, passcodeHash = "") {
  const cookieVal = readCookie(c.req.raw.headers, `fv_share_${token}`);
  if (!cookieVal) return false;
  const cfg = c.get("config");
  const expected = await signUnlockCookieValue(
    cfg.shareCookieSecret,
    token,
    passcodeHash,
    cfg.env === "production"
  );
  return constantTimeEqual(cookieVal, expected);
}
__name(hasValidUnlockCookie, "hasValidUnlockCookie");
async function setUnlockCookieHeader(c, token, passcodeHash = "") {
  const cfg = c.get("config");
  const val = await signUnlockCookieValue(
    cfg.shareCookieSecret,
    token,
    passcodeHash,
    cfg.env === "production"
  );
  const secure = cfg.env === "production" ? "; Secure" : "";
  const sameSite = cfg.env === "production" ? "None" : "Lax";
  c.header(
    "Set-Cookie",
    `fv_share_${token}=${val}; Path=/; HttpOnly; SameSite=${sameSite}${secure}; Max-Age=43200`
  );
}
__name(setUnlockCookieHeader, "setUnlockCookieHeader");
function applyShareSecurityHeaders(c, res) {
  const sanitized = {
    ...res,
    shareLink: {
      ...res.shareLink,
      allowedEmails: void 0
    }
  };
  if (sanitized.shareLink.accessMode !== ShareAccessModes.Public) {
    c.header("Cache-Control", "private, no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Robots-Tag", "noindex, nofollow");
  }
  if (!sanitized.shareLink.allowEmbed) {
    c.header("X-Frame-Options", "DENY");
    c.header("Content-Security-Policy", "frame-ancestors 'none'");
  } else {
    const safeOrigins = [];
    for (const raw2 of sanitized.shareLink.allowedEmbedOrigins ?? []) {
      const norm = normalizeOrigin(raw2);
      if (norm) safeOrigins.push(norm);
    }
    const ancestors = safeOrigins.length > 0 ? `'self' ${safeOrigins.join(" ")}` : "*";
    c.header("Content-Security-Policy", `frame-ancestors ${ancestors}`);
  }
  return sanitized;
}
__name(applyShareSecurityHeaders, "applyShareSecurityHeaders");
async function handleVerifyTurnstile(c) {
  const cfg = c.get("config");
  const body = await decodeJson(c.req.raw, cfg.maxBodyBytes, true);
  const result = await verifyTurnstileToken(
    cfg,
    String(body.token ?? ""),
    getClientIp(c.req.raw.headers, cfg.env === "production")
  );
  return writeJson(c, 200, result);
}
__name(handleVerifyTurnstile, "handleVerifyTurnstile");
async function handleListShares(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const resourceType = (c.req.query("resourceType") ?? "").trim();
  const resourceId = (c.req.query("resourceId") ?? "").trim();
  const result = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    (tx) => sharingRepo.listForResourceWithQuota(tx, identity.clerkUserId, orgId, resourceType, resourceId)
  );
  return writeJson(c, 200, result);
}
__name(handleListShares, "handleListShares");
async function handleListFlipbookShareLinks(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const flipbookId = (c.req.param("id") ?? "").trim();
  const result = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    (tx) => sharingRepo.listForResourceWithQuota(tx, identity.clerkUserId, orgId, ShareResourceTypes.Ebook, flipbookId)
  );
  return writeJson(c, 200, { shareLinks: result.shareLinks, shareQuota: result.shareQuota });
}
__name(handleListFlipbookShareLinks, "handleListFlipbookShareLinks");
async function handleCreateShare(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const raw2 = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, true);
  const parsed = createShareSchema.safeParse(raw2);
  const body = parsed.success ? parsed.data : createShareSchema.parse({});
  const paramBookId = (c.req.param("id") ?? "").trim();
  const resourceId = body.resourceId.trim() || paramBookId;
  const expiresAt = body.expiresInHours && body.expiresInHours > 0 ? new Date(Date.now() + body.expiresInHours * 3600 * 1e3).toISOString() : null;
  const shareLink = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    (tx) => sharingRepo.create(tx, {
      userId: identity.clerkUserId,
      orgId,
      resourceType: body.resourceType.trim() || ShareResourceTypes.Ebook,
      resourceId,
      label: body.label,
      accessMode: body.accessMode.trim() || (body.passcode ? ShareAccessModes.Passcode : ShareAccessModes.Public),
      passcode: body.passcode,
      allowDownload: body.allowDownload,
      allowPrint: body.allowPrint,
      allowEmbed: body.allowEmbed,
      allowedEmbedOrigins: body.allowedEmbedOrigins,
      includeSubfolders: body.includeSubfolders,
      chapterStartPage: body.chapterStartPage,
      chapterEndPage: body.chapterEndPage,
      allowedEmails: body.allowedEmails,
      expiresAt,
      maxViews: body.maxViews
    })
  );
  await deleteEdgeCacheKey("share", shareCacheKey(shareLink.token));
  return writeJson(c, 201, {
    shareLink,
    shareToken: shareLink.token,
    shareUrl: `/s/${shareLink.token}`
  });
}
__name(handleCreateShare, "handleCreateShare");
async function handleUpdateShare(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const linkId = (c.req.param("linkId") ?? "").trim();
  if (!isUUID(linkId)) throw badRequest("Invalid share link ID.");
  const raw2 = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, true);
  const parsed = updateShareSchema.safeParse(raw2);
  const body = parsed.success ? parsed.data : {};
  let clearExpiresAt = false;
  let expiresAt;
  if (body.expiresInHours !== void 0 && body.expiresInHours !== null) {
    if (body.expiresInHours <= 0) clearExpiresAt = true;
    else expiresAt = new Date(Date.now() + body.expiresInHours * 3600 * 1e3).toISOString();
  }
  const { shareLink, oldToken } = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    (tx) => sharingRepo.update(tx, identity.clerkUserId, orgId, linkId, {
      label: body.label,
      accessMode: body.accessMode ? body.accessMode.trim() : void 0,
      passcode: body.passcode,
      allowDownload: body.allowDownload,
      allowPrint: body.allowPrint,
      allowEmbed: body.allowEmbed,
      allowedEmbedOrigins: body.allowedEmbedOrigins,
      hasAllowedEmbedOrigins: body.allowedEmbedOrigins !== void 0,
      allowedEmails: body.allowedEmails,
      hasAllowedEmails: body.allowedEmails !== void 0,
      includeSubfolders: body.includeSubfolders,
      expiresAt,
      clearExpiresAt,
      maxViews: body.maxViews ?? void 0,
      clearMaxViews: body.maxViews !== void 0 && body.maxViews !== null && body.maxViews <= 0
    })
  );
  await Promise.all([
    deleteEdgeCacheKey("share", shareCacheKey(oldToken)),
    deleteEdgeCacheKey("share", shareCacheKey(shareLink.token))
  ]);
  return writeJson(c, 200, { shareLink });
}
__name(handleUpdateShare, "handleUpdateShare");
async function handleRevokeShare(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const linkId = (c.req.param("linkId") ?? "").trim();
  if (!isUUID(linkId)) throw badRequest("Invalid share link ID.");
  const revokedToken = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    (tx) => sharingRepo.revoke(tx, identity.clerkUserId, orgId, linkId)
  );
  await deleteEdgeCacheKey("share", shareCacheKey(revokedToken));
  return writeJson(c, 200, { revoked: true });
}
__name(handleRevokeShare, "handleRevokeShare");
async function handleRotateShare(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const linkId = (c.req.param("linkId") ?? "").trim();
  if (!isUUID(linkId)) throw badRequest("Invalid share link ID.");
  const { shareLink, oldToken } = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    (tx) => sharingRepo.rotate(tx, identity.clerkUserId, orgId, linkId)
  );
  await Promise.all([
    deleteEdgeCacheKey("share", shareCacheKey(oldToken)),
    deleteEdgeCacheKey("share", shareCacheKey(shareLink.token))
  ]);
  return writeJson(c, 200, { shareLink });
}
__name(handleRotateShare, "handleRotateShare");
async function handleAddShareInvite(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const linkId = (c.req.param("linkId") ?? "").trim();
  if (!isUUID(linkId)) throw badRequest("Invalid share link ID.");
  const body = await decodeJson(c.req.raw, c.get("config").maxBodyBytes, true);
  const { shareLink, oldToken } = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    (tx) => sharingRepo.addInvite(tx, identity.clerkUserId, orgId, linkId, String(body.email ?? ""))
  );
  await deleteEdgeCacheKey("share", shareCacheKey(oldToken));
  return writeJson(c, 200, { shareLink });
}
__name(handleAddShareInvite, "handleAddShareInvite");
async function handleRemoveShareInvite(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = (c.req.header("x-org-id") ?? "").trim();
  const linkId = (c.req.param("linkId") ?? "").trim();
  const email = (c.req.param("email") ?? "").trim();
  if (!isUUID(linkId)) throw badRequest("Invalid share link ID.");
  const { shareLink, oldToken } = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId || void 0 },
    (tx) => sharingRepo.removeInvite(tx, identity.clerkUserId, orgId, linkId, email)
  );
  await deleteEdgeCacheKey("share", shareCacheKey(oldToken));
  return writeJson(c, 200, { shareLink });
}
__name(handleRemoveShareInvite, "handleRemoveShareInvite");
async function handleResolveShare(c) {
  const token = (c.req.param("token") ?? c.req.param("shareToken") ?? "").trim();
  const identity = c.get("identity");
  const passcodeVerified = await hasValidUnlockCookie(c, token);
  if (!identity?.clerkUserId && !passcodeVerified) {
    const cached = await readEdgeCacheJson("share", shareCacheKey(token));
    if (cached && cached.shareLink.accessMode === ShareAccessModes.Public && !cached.requiresPasscode) {
      return writeJson(c, 200, applyShareSecurityHeaders(c, cached));
    }
  }
  const res = await sharingRepo.resolve(c.get("getSql")(), {
    token,
    callerUserId: identity?.clerkUserId,
    callerEmail: identity?.email,
    passcodeVerified
  });
  const sanitized = applyShareSecurityHeaders(c, res);
  if (sanitized.shareLink.accessMode === ShareAccessModes.Public && !sanitized.requiresPasscode) {
    await writeEdgeCacheJson("share", shareCacheKey(token), sanitized, 30, 60);
  }
  return writeJson(c, 200, sanitized);
}
__name(handleResolveShare, "handleResolveShare");
async function handleResolveSharePost(c) {
  const token = (c.req.param("token") ?? c.req.param("shareToken") ?? "").trim();
  let passcodeVerified = await hasValidUnlockCookie(c, token);
  if (!passcodeVerified) {
    const body = await decodeJson(
      c.req.raw,
      c.get("config").maxBodyBytes,
      true
    );
    const candidate = body.passcode || body.password || "";
    if (candidate) {
      const lockKey = passcodeLockoutKey(c, token);
      const lock = await checkKvLockout(c.env.CACHE_KV, lockKey, 5);
      if (lock.locked) {
        throw rateLimited(900, "Too many failed passcode attempts. Please wait 15 minutes and try again.");
      }
      try {
        await sharingRepo.unlock(c.get("getSql")(), token, candidate);
      } catch (err) {
        await recordKvLockoutFailure(c.env.CACHE_KV, lockKey, 900);
        throw err;
      }
      await clearKvLockout(c.env.CACHE_KV, lockKey);
      await setUnlockCookieHeader(c, token);
      passcodeVerified = true;
    }
  }
  const identity = c.get("identity");
  const res = await sharingRepo.resolve(c.get("getSql")(), {
    token,
    callerUserId: identity?.clerkUserId,
    callerEmail: identity?.email,
    passcodeVerified
  });
  if (res.requiresPasscode) {
    throw new AppError({
      status: 401,
      code: ErrorCodes.InvalidPasscode,
      message: "Passcode required to view this shared publication."
    });
  }
  return writeJson(c, 200, applyShareSecurityHeaders(c, res));
}
__name(handleResolveSharePost, "handleResolveSharePost");
async function handleUnlockShare(c) {
  const token = (c.req.param("token") ?? c.req.param("shareToken") ?? "").trim();
  const body = await decodeJson(
    c.req.raw,
    c.get("config").maxBodyBytes,
    true
  );
  const candidate = body.passcode || body.password || "";
  const lockKey = passcodeLockoutKey(c, token);
  const lock = await checkKvLockout(c.env.CACHE_KV, lockKey, 5);
  if (lock.locked) {
    throw rateLimited(900, "Too many failed passcode attempts. Please wait 15 minutes and try again.");
  }
  try {
    await sharingRepo.unlock(c.get("getSql")(), token, candidate);
  } catch (err) {
    await recordKvLockoutFailure(c.env.CACHE_KV, lockKey, 900);
    throw err;
  }
  await clearKvLockout(c.env.CACHE_KV, lockKey);
  await setUnlockCookieHeader(c, token);
  return writeJson(c, 200, { unlocked: true });
}
__name(handleUnlockShare, "handleUnlockShare");
async function handleVerifyFlipbookPasscode(c) {
  const cfg = c.get("config");
  const flipbookId = (c.req.param("id") ?? "").trim();
  const body = await decodeJson(c.req.raw, cfg.maxBodyBytes, true);
  const candidate = body.passcode || body.password || "";
  if (!flipbookId || !candidate) {
    throw badRequest("Flipbook ID and passcode are required.");
  }
  const clientIp = getClientIp(c.req.raw.headers, cfg.env === "production");
  const botCheck = await verifyTurnstileToken(cfg, body.turnstileToken ?? "", clientIp);
  if (!botCheck.success) {
    throw forbidden(ErrorCodes.Forbidden, botCheck.error || "Bot verification failed.");
  }
  const lockKey = passcodeLockoutKey(c, flipbookId);
  const lock = await checkKvLockout(c.env.CACHE_KV, lockKey, 5);
  if (lock.locked) {
    throw rateLimited(900, "Too many failed passcode attempts. Please wait 15 minutes and try again.");
  }
  const sql = c.get("getSql")();
  const byId = isUUID(flipbookId);
  const rows = byId ? await sql`
        SELECT id::text AS id, title, COALESCE(description, '') AS description,
               storage_path, COALESCE(pages, '[]'::jsonb) AS pages,
               COALESCE(settings, '{}'::jsonb) AS settings,
               COALESCE(visibility, 'private') AS visibility,
               COALESCE(passcode_hash, '') AS passcode_hash,
               NOT COALESCE(disable_download, false) AS allow_download,
               NOT COALESCE(disable_print, false) AS allow_print
        FROM public.flipbooks
        WHERE id = ${flipbookId}::uuid AND deleted_at IS NULL
        LIMIT 1
      ` : await sql`
        SELECT id::text AS id, title, COALESCE(description, '') AS description,
               storage_path, COALESCE(pages, '[]'::jsonb) AS pages,
               COALESCE(settings, '{}'::jsonb) AS settings,
               COALESCE(visibility, 'private') AS visibility,
               COALESCE(passcode_hash, '') AS passcode_hash,
               NOT COALESCE(disable_download, false) AS allow_download,
               NOT COALESCE(disable_print, false) AS allow_print
        FROM public.flipbooks
        WHERE slug = ${flipbookId} AND deleted_at IS NULL
        LIMIT 1
      `;
  const fb = rows[0];
  if (!fb || fb.visibility === "private") {
    throw notFound("Flipbook unavailable.");
  }
  const storedHash = String(fb.passcode_hash ?? "");
  const valid = storedHash ? await verifyPasscode(candidate, storedHash) : false;
  if (!valid) {
    await recordKvLockoutFailure(c.env.CACHE_KV, lockKey, 900);
    throw unauthorized("Incorrect passcode.");
  }
  await clearKvLockout(c.env.CACHE_KV, lockKey);
  await setUnlockCookieHeader(c, String(fb.id));
  let signedUrl = null;
  const r2 = c.get("r2");
  const storagePath = typeof fb.storage_path === "string" ? fb.storage_path.trim() : "";
  if (storagePath && r2.isPresignConfigured() && !storagePath.startsWith("http")) {
    signedUrl = await r2.presignGetObject(storagePath, 300).catch(() => null);
  } else if (storagePath.startsWith("http")) {
    signedUrl = storagePath;
  }
  return writeJson(c, 200, {
    unlocked: true,
    signedUrl,
    expiresInSeconds: 300,
    flipbook: {
      id: fb.id,
      title: fb.title,
      description: fb.description,
      pages: fb.pages,
      settings: fb.settings,
      allowDownload: Boolean(fb.allow_download),
      allowPrint: Boolean(fb.allow_print)
    }
  });
}
__name(handleVerifyFlipbookPasscode, "handleVerifyFlipbookPasscode");
async function handleListGrants(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const flipbookId = (c.req.param("id") ?? "").trim();
  const grants = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    const owned = await tx`
      SELECT id::text AS id FROM public.flipbooks
      WHERE id = ${flipbookId}::uuid AND user_id = ${identity.clerkUserId} AND deleted_at IS NULL
      LIMIT 1
    `;
    if (!owned[0]) throw notFound("Flipbook not found.");
    return sharingRepo.listGrants(tx, flipbookId);
  });
  return writeJson(c, 200, { grants });
}
__name(handleListGrants, "handleListGrants");
async function handleAddGrant(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const flipbookId = (c.req.param("id") ?? "").trim();
  const body = await decodeJson(
    c.req.raw,
    c.get("config").maxBodyBytes,
    true
  );
  const email = body.email || body.granteeEmail || "";
  const grant = await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    const owned = await tx`
      SELECT id::text AS id FROM public.flipbooks
      WHERE id = ${flipbookId}::uuid AND user_id = ${identity.clerkUserId} AND deleted_at IS NULL
      LIMIT 1
    `;
    if (!owned[0]) throw notFound("Flipbook not found.");
    return sharingRepo.addGrant(tx, flipbookId, identity.clerkUserId, email, body.role || "viewer");
  });
  return writeJson(c, 201, { grant });
}
__name(handleAddGrant, "handleAddGrant");
async function handleDeleteGrant(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const flipbookId = (c.req.param("id") ?? "").trim();
  const grantId = (c.req.param("grantId") ?? "").trim();
  await withWorkspaceTx(c.get("getSql")(), { userId: identity.clerkUserId }, async (tx) => {
    const owned = await tx`
      SELECT id::text AS id FROM public.flipbooks
      WHERE id = ${flipbookId}::uuid AND user_id = ${identity.clerkUserId} AND deleted_at IS NULL
      LIMIT 1
    `;
    if (!owned[0]) throw notFound("Flipbook not found.");
    await sharingRepo.deleteGrant(tx, flipbookId, grantId);
  });
  return writeNoContent(c);
}
__name(handleDeleteGrant, "handleDeleteGrant");

// src/repository/auditRepo.ts
function toIso12(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
__name(toIso12, "toIso");
var AuditRepo = class {
  static {
    __name(this, "AuditRepo");
  }
  async append(db, entry) {
    const id = entry.id || newUUIDv4();
    const createdAt = entry.createdAt || (/* @__PURE__ */ new Date()).toISOString();
    const metaJson = JSON.stringify(entry.metadata ?? {});
    try {
      await db`
        INSERT INTO public.audit_logs (
          id, workspace_id, actor_id, actor_user_id, action, target_type,
          target_id, metadata, ip_address, request_id, created_at
        )
        VALUES (
          ${id}::uuid, ${entry.workspaceId}::uuid, ${entry.actorUserId}, ${entry.actorUserId},
          ${entry.action}, ${entry.targetType}, ${entry.targetId}, ${metaJson}::jsonb,
          ${entry.ipAddress ?? ""}, ${entry.requestId ?? ""}, ${createdAt}::timestamptz
        )
      `;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
  async listByWorkspace(db, workspaceId, limit = 20, offset = 0) {
    const safeLimit = limit <= 0 || limit > 100 ? 20 : limit;
    const safeOffset = offset < 0 ? 0 : offset;
    try {
      const rows = await db`
        SELECT id::text AS id, workspace_id::text AS workspace_id,
               COALESCE(actor_user_id, actor_id) AS actor_user_id,
               action, target_type, COALESCE(target_id, '') AS target_id,
               metadata, COALESCE(ip_address, '') AS ip_address,
               COALESCE(request_id, '') AS request_id, created_at
        FROM public.audit_logs
        WHERE workspace_id = ${workspaceId}::uuid
        ORDER BY created_at DESC
        LIMIT ${safeLimit} OFFSET ${safeOffset}
      `;
      return rows.map((r) => {
        let meta;
        if (typeof r.metadata === "string") {
          try {
            meta = JSON.parse(r.metadata);
          } catch {
            meta = void 0;
          }
        } else if (r.metadata && typeof r.metadata === "object") {
          meta = r.metadata;
        }
        return {
          id: r.id,
          workspaceId: r.workspace_id,
          actorUserId: r.actor_user_id,
          action: r.action,
          targetType: r.target_type,
          targetId: r.target_id,
          metadata: meta,
          ipAddress: r.ip_address || void 0,
          requestId: r.request_id || void 0,
          createdAt: toIso12(r.created_at)
        };
      });
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
};

// src/service/workspaceService.ts
var EMAIL_SIMPLE_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var WorkspaceService = class {
  static {
    __name(this, "WorkspaceService");
  }
  workspaces = new WorkspaceRepo();
  audits = new AuditRepo();
  async authorize(db, workspaceId, userId, perm, forUpdate) {
    const { workspace, member } = await this.workspaces.getWorkspaceAndMember(
      db,
      workspaceId,
      userId,
      forUpdate
    );
    authorizeWorkspacePermission(workspace, member, perm);
    return { workspace, member };
  }
  async listForUser(sql, identity) {
    return withWorkspaceTx(sql, { userId: identity.clerkUserId }, async (tx) => {
      await this.workspaces.ensurePersonal(tx, identity.clerkUserId, identity.email, identity.name);
      return this.workspaces.listForUser(tx, identity.clerkUserId);
    });
  }
  async provisionBilling(sql, kv, identity, input) {
    const subStatus = input.subscriptionStatus || SubscriptionStatuses.Active;
    let created = false;
    const workspace = await withWorkspaceTx(
      sql,
      { userId: identity.clerkUserId, workspaceId: input.workspaceId || void 0 },
      async (tx) => {
        if (input.plan === Plans.Standard) {
          const { workspace: personal } = await this.workspaces.ensurePersonal(
            tx,
            identity.clerkUserId,
            identity.email,
            identity.name
          );
          const updated = {
            ...personal,
            plan: Plans.Standard,
            seatLimit: 1,
            subscriptionStatus: subStatus,
            updatedAt: (/* @__PURE__ */ new Date()).toISOString()
          };
          await this.workspaces.saveWorkspace(tx, updated);
          await this.audits.append(tx, {
            workspaceId: updated.id,
            actorUserId: identity.clerkUserId,
            action: "plan.upgraded",
            targetType: "workspace",
            targetId: updated.id,
            metadata: { plan: "standard" },
            requestId: input.requestId
          });
          return updated;
        }
        if (input.plan === Plans.Enterprise) {
          if (input.workspaceId) {
            const { workspace: existing } = await this.authorize(
              tx,
              input.workspaceId,
              identity.clerkUserId,
              "billing:manage",
              true
            );
            let nextSeats = existing.seatLimit;
            if (input.seatLimit && input.seatLimit > 0) {
              const usage = await this.workspaces.seatUsage(tx, existing.id);
              if (input.seatLimit < usage.active + usage.pending) {
                throw conflict(
                  ErrorCodes.SeatLimitBelowUse,
                  "Cannot reduce seat_limit below active members plus pending invitations."
                ).withMeta("activeSeats", usage.active).withMeta("pendingSeats", usage.pending);
              }
              nextSeats = input.seatLimit;
            }
            const updated = {
              ...existing,
              seatLimit: nextSeats,
              subscriptionStatus: subStatus,
              updatedAt: (/* @__PURE__ */ new Date()).toISOString()
            };
            await this.workspaces.saveWorkspace(tx, updated);
            await this.audits.append(tx, {
              workspaceId: updated.id,
              actorUserId: identity.clerkUserId,
              action: "plan.updated",
              targetType: "workspace",
              targetId: updated.id,
              metadata: { seatLimit: nextSeats, status: subStatus },
              requestId: input.requestId
            });
            return updated;
          }
          const name = (input.organizationName ?? "").trim() || "Enterprise Organization";
          const seats = input.seatLimit && input.seatLimit >= 2 ? input.seatLimit : 5;
          const now = (/* @__PURE__ */ new Date()).toISOString();
          const ws = {
            id: newUUIDv4(),
            name,
            slug: slugify(name, "org"),
            type: WorkspaceTypes.Enterprise,
            plan: Plans.Enterprise,
            ownerUserId: identity.clerkUserId,
            seatLimit: seats,
            subscriptionStatus: subStatus,
            createdAt: now,
            updatedAt: now
          };
          const adminMember = {
            id: newUUIDv4(),
            workspaceId: ws.id,
            userId: identity.clerkUserId,
            email: identity.email.trim().toLowerCase(),
            role: Roles.Admin,
            status: MemberStatuses.Active,
            joinedAt: now
          };
          await this.workspaces.saveWorkspace(tx, ws, adminMember);
          created = true;
          await this.audits.append(tx, {
            workspaceId: ws.id,
            actorUserId: identity.clerkUserId,
            action: "org.created",
            targetType: "workspace",
            targetId: ws.id,
            metadata: { seatLimit: seats },
            requestId: input.requestId
          });
          return ws;
        }
        throw validationError("Plan must be standard or enterprise.", [
          { field: "plan", message: "must be standard or enterprise" }
        ]);
      }
    );
    await invalidateUserAuthCache(kv, identity.clerkUserId, [workspace.id]);
    return { workspace, created };
  }
  async createInvitation(sql, workspaceId, actor, email, role, requestId) {
    const normEmail = email.trim().toLowerCase();
    if (!EMAIL_SIMPLE_RE.test(normEmail)) {
      throw validationError("Valid email address is required.", [
        { field: "email", message: "invalid email address" }
      ]);
    }
    if (role !== Roles.Editor && role !== Roles.Viewer) {
      throw validationError("Invitation role must be editor or viewer.", [
        { field: "role", message: "must be editor or viewer" }
      ]);
    }
    const { raw: raw2, hash: hash2 } = await generateTokenPair();
    const invitation = await withWorkspaceTx(
      sql,
      { userId: actor.clerkUserId, workspaceId },
      async (tx) => {
        const { workspace } = await this.authorize(
          tx,
          workspaceId,
          actor.clerkUserId,
          "members:invite",
          true
        );
        const usage = await this.workspaces.seatUsage(tx, workspaceId);
        if (usage.active + usage.pending >= workspace.seatLimit) {
          throw forbidden(
            ErrorCodes.QuotaExceeded,
            "Organization seat limit reached. Upgrade seats or revoke pending invitations."
          ).withMeta("seatLimit", workspace.seatLimit).withMeta("activeSeats", usage.active).withMeta("pendingInvites", usage.pending);
        }
        const now = Date.now();
        const created = await this.workspaces.createInvitation(tx, {
          id: newUUIDv4(),
          workspaceId,
          email: normEmail,
          role,
          tokenHash: hash2,
          status: InviteStatuses.Pending,
          invitedBy: actor.clerkUserId,
          expiresAt: new Date(now + 7 * 24 * 60 * 60 * 1e3).toISOString(),
          createdAt: new Date(now).toISOString()
        });
        await this.audits.append(tx, {
          workspaceId,
          actorUserId: actor.clerkUserId,
          action: "member.invited",
          targetType: "invitation",
          targetId: created.id,
          metadata: { role },
          requestId
        });
        return created;
      }
    );
    return { invitation, acceptUrl: `/invite/accept?token=${raw2}` };
  }
  async listInvitations(sql, workspaceId, actorId) {
    return withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      const { workspace } = await this.authorize(tx, workspaceId, actorId, "members:invite", false);
      const [invitations, usage] = await Promise.all([
        this.workspaces.listInvitations(tx, workspaceId),
        this.workspaces.seatUsage(tx, workspaceId)
      ]);
      return {
        workspace,
        invitations,
        activeSeats: usage.active,
        pendingInvites: usage.pending
      };
    });
  }
  async resendInvitation(sql, workspaceId, inviteId, actorId, requestId) {
    const { raw: raw2, hash: hash2 } = await generateTokenPair();
    const invitation = await withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, "members:invite", false);
      const nextExp = new Date(Date.now() + 7 * 24 * 60 * 60 * 1e3).toISOString();
      const updated = await this.workspaces.rotateInvitationToken(
        tx,
        workspaceId,
        inviteId,
        hash2,
        nextExp
      );
      await this.audits.append(tx, {
        workspaceId,
        actorUserId: actorId,
        action: "invite.resent",
        targetType: "invitation",
        targetId: inviteId,
        requestId
      });
      return updated;
    });
    return { invitation, acceptUrl: `/invite/accept?token=${raw2}` };
  }
  async revokeInvitation(sql, workspaceId, inviteId, actorId, requestId) {
    return withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, "members:invite", false);
      const inv = await this.workspaces.getInvitationById(tx, workspaceId, inviteId);
      await this.workspaces.updateInvitationStatus(tx, inviteId, InviteStatuses.Revoked, null);
      await this.audits.append(tx, {
        workspaceId,
        actorUserId: actorId,
        action: "invite.revoked",
        targetType: "invitation",
        targetId: inviteId,
        requestId
      });
      return { ...inv, status: InviteStatuses.Revoked };
    });
  }
  async previewInvitation(sql, rawToken) {
    const hash2 = await sha256Hex(rawToken.trim());
    const { invitation, organizationName } = await this.workspaces.getInvitationByTokenHash(sql, hash2);
    return {
      organizationName,
      role: invitation.role,
      maskedEmail: maskEmail(invitation.email),
      status: invitation.status,
      expiresAt: invitation.expiresAt
    };
  }
  async acceptInvitation(sql, kv, rawToken, actor, requestId) {
    const hash2 = await sha256Hex(rawToken.trim());
    const result = await withWorkspaceTx(sql, { userId: actor.clerkUserId }, async (tx) => {
      const { invitation } = await this.workspaces.getInvitationByTokenHash(tx, hash2);
      if (invitation.status !== InviteStatuses.Pending) {
        throw conflict(ErrorCodes.Conflict, `Invitation is ${invitation.status}.`);
      }
      if (!actor.emailVerified || !actor.email || actor.email.trim().toLowerCase() !== invitation.email.toLowerCase()) {
        throw conflict(
          ErrorCodes.EmailMismatch,
          "Signed in email does not match the invited email address."
        ).withMeta("signedInAs", maskEmail(actor.email)).withMeta("invitedEmail", maskEmail(invitation.email));
      }
      const workspace = await this.workspaces.getWorkspaceById(tx, invitation.workspaceId);
      if (isWorkspaceFrozen(workspace)) {
        throw forbidden(ErrorCodes.OrgBillingFrozen, "Organization subscription is inactive.");
      }
      const usage = await this.workspaces.seatUsage(tx, workspace.id);
      if (usage.active >= workspace.seatLimit) {
        throw forbidden(ErrorCodes.QuotaExceeded, "Organization seat limit reached.");
      }
      await this.workspaces.addMember(tx, {
        id: newUUIDv4(),
        workspaceId: workspace.id,
        userId: actor.clerkUserId,
        email: actor.email.trim().toLowerCase(),
        role: invitation.role,
        status: MemberStatuses.Active,
        joinedAt: (/* @__PURE__ */ new Date()).toISOString(),
        invitedBy: invitation.invitedBy
      });
      await this.workspaces.updateInvitationStatus(
        tx,
        invitation.id,
        InviteStatuses.Accepted,
        actor.clerkUserId
      );
      await this.audits.append(tx, {
        workspaceId: workspace.id,
        actorUserId: actor.clerkUserId,
        action: "member.joined",
        targetType: "member",
        targetId: actor.clerkUserId,
        metadata: { role: invitation.role },
        requestId
      });
      return { workspace, role: invitation.role };
    });
    await invalidateUserAuthCache(kv, actor.clerkUserId, [result.workspace.id]);
    return result;
  }
  async declineInvitation(sql, rawToken) {
    const hash2 = await sha256Hex(rawToken.trim());
    const { invitation } = await this.workspaces.getInvitationByTokenHash(sql, hash2);
    if (invitation.status === InviteStatuses.Pending) {
      await this.workspaces.updateInvitationStatus(sql, invitation.id, InviteStatuses.Revoked, null);
    }
  }
  async listMembers(sql, workspaceId, actorId) {
    return withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, "resource:read", false);
      return this.workspaces.listMembers(tx, workspaceId);
    });
  }
  async updateMemberRole(sql, kv, workspaceId, memberId, actorId, role, requestId) {
    if (role !== Roles.Editor && role !== Roles.Viewer) {
      throw validationError("role must be editor or viewer", [
        { field: "role", message: "must be editor or viewer" }
      ]);
    }
    const updated = await withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, "members:manage", false);
      const member = await this.workspaces.updateMemberRole(tx, workspaceId, memberId, role);
      await this.audits.append(tx, {
        workspaceId,
        actorUserId: actorId,
        action: "member.role_changed",
        targetType: "member",
        targetId: member.userId,
        metadata: { role },
        requestId
      });
      return member;
    });
    await invalidateUserAuthCache(kv, updated.userId, [workspaceId]);
    return updated;
  }
  async removeMember(sql, kv, workspaceId, memberId, actorId, requestId) {
    const { removedUserId, revokedKeyHashes } = await withWorkspaceTx(
      sql,
      { userId: actorId, workspaceId },
      async (tx) => {
        await this.authorize(tx, workspaceId, actorId, "members:manage", false);
        const uid2 = await this.workspaces.removeMember(tx, workspaceId, memberId);
        const hashes = await revokeCreatorKeysInWorkspace(tx, workspaceId, uid2, actorId);
        await this.audits.append(tx, {
          workspaceId,
          actorUserId: actorId,
          action: "member.removed",
          targetType: "member",
          targetId: uid2,
          metadata: { revokedApiKeys: hashes.length },
          requestId
        });
        return { removedUserId: uid2, revokedKeyHashes: hashes };
      }
    );
    await Promise.all([
      invalidateUserAuthCache(kv, removedUserId, [workspaceId]),
      ...revokedKeyHashes.map((h) => invalidateApiKeyCache(h))
    ]);
  }
  async leaveWorkspace(sql, kv, workspaceId, actorId, requestId) {
    await withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, "resource:read", false);
      await this.workspaces.removeMember(tx, workspaceId, actorId);
      await this.audits.append(tx, {
        workspaceId,
        actorUserId: actorId,
        action: "member.left",
        targetType: "member",
        targetId: actorId,
        requestId
      });
    });
    await invalidateUserAuthCache(kv, actorId, [workspaceId]);
  }
  async transferAdmin(sql, kv, workspaceId, actorId, targetUserId, confirmSlug = "", requestId) {
    const updated = await withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      const { workspace } = await this.authorize(tx, workspaceId, actorId, "admin:transfer", true);
      if (confirmSlug && confirmSlug !== workspace.slug) {
        throw badRequest("Confirmation slug does not match organization slug.");
      }
      if (targetUserId === actorId) {
        throw badRequest("Target user is already the organization admin.");
      }
      const ws = await this.workspaces.transferAdmin(tx, workspaceId, actorId, targetUserId);
      await this.audits.append(tx, {
        workspaceId,
        actorUserId: actorId,
        action: "admin.transferred",
        targetType: "workspace",
        targetId: workspaceId,
        metadata: { newAdminUserId: targetUserId },
        requestId
      });
      return ws;
    });
    await Promise.all([
      invalidateUserAuthCache(kv, actorId, [workspaceId]),
      invalidateUserAuthCache(kv, targetUserId, [workspaceId])
    ]);
    return updated;
  }
  async listAuditLogs(sql, workspaceId, actorId, limit, offset) {
    return withWorkspaceTx(sql, { userId: actorId, workspaceId }, async (tx) => {
      await this.authorize(tx, workspaceId, actorId, "audit:read", false);
      return this.audits.listByWorkspace(tx, workspaceId, limit, offset);
    });
  }
  static safeUnexpectedError(err) {
    return internalError("Workspace operation failed.", err);
  }
};

// src/http/httpx/pagination.ts
function parseOffsetPage(url, defaultLimit = 20, maxLimit = 100) {
  const safeDefault = defaultLimit > 0 ? defaultLimit : 20;
  const safeMax = maxLimit > 0 ? maxLimit : 100;
  const rawLimit = Number.parseInt(url.searchParams.get("limit") ?? "", 10);
  let limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : safeDefault;
  if (limit > safeMax) limit = safeMax;
  const rawOffset = url.searchParams.get("offset");
  const parsedOffset = Number.parseInt(rawOffset ?? "", 10);
  let offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;
  const rawPage = Number.parseInt(url.searchParams.get("page") ?? "", 10);
  if (rawOffset === null && Number.isFinite(rawPage) && rawPage > 1) {
    offset = (rawPage - 1) * limit;
  }
  return { limit, offset };
}
__name(parseOffsetPage, "parseOffsetPage");

// src/http/handlers/workspaceHandler.ts
var workspaceSvc = new WorkspaceService();
var provisionBillingSchema = external_exports.object({
  plan: external_exports.enum(["standard", "enterprise"]),
  organizationName: external_exports.string().optional().default(""),
  seatLimit: external_exports.number().int().optional().default(0),
  subscriptionStatus: external_exports.enum(["free", "active", "trialing", "past_due", "canceled", "unpaid"]).optional(),
  workspaceId: external_exports.string().optional().default("")
});
var createInvitationSchema = external_exports.object({
  email: external_exports.string().email(),
  role: external_exports.enum(["editor", "viewer"])
});
var tokenBodySchema = external_exports.object({
  token: external_exports.string().min(8)
});
var updateMemberRoleSchema = external_exports.object({
  role: external_exports.enum(["editor", "viewer"])
});
var transferAdminSchema = external_exports.object({
  targetUserId: external_exports.string().min(1),
  confirmSlug: external_exports.string().optional().default("")
});
async function handleListWorkspaces(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const summaries = await workspaceSvc.listForUser(c.get("getSql")(), identity);
  const workspaces = summaries.map((s) => ({
    id: s.workspace.id,
    name: s.workspace.name,
    slug: s.workspace.slug,
    type: s.workspace.type,
    plan: s.workspace.plan,
    ownerUserId: s.workspace.ownerUserId,
    seatLimit: s.workspace.seatLimit,
    activeSeats: s.activeSeats,
    pendingInvites: s.pendingInvites,
    subscriptionStatus: s.workspace.subscriptionStatus,
    role: s.role
  }));
  return writeJson(c, 200, { workspaces });
}
__name(handleListWorkspaces, "handleListWorkspaces");
async function handleProvisionBilling(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const cfg = c.get("config");
  const req = await decodeAndValidate(c.req.raw, provisionBillingSchema, cfg.maxBodyBytes);
  if (!cfg.adminUserIds.includes(identity.clerkUserId)) {
    throw forbidden(
      ErrorCodes.Forbidden,
      "Direct plan provisioning requires admin privileges or verified payment settlement."
    );
  }
  const { workspace, created } = await workspaceSvc.provisionBilling(
    c.get("getSql")(),
    c.env.CACHE_KV,
    identity,
    { ...req, requestId: c.get("requestId") }
  );
  return writeJson(c, created ? 201 : 200, { workspace });
}
__name(handleProvisionBilling, "handleProvisionBilling");
async function handleCreateInvitation(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const req = await decodeAndValidate(
    c.req.raw,
    createInvitationSchema,
    c.get("config").maxBodyBytes
  );
  const workspaceId = c.req.param("workspaceId") ?? "";
  const { invitation, acceptUrl } = await workspaceSvc.createInvitation(
    c.get("getSql")(),
    workspaceId,
    identity,
    req.email,
    req.role,
    c.get("requestId")
  );
  return writeJson(c, 201, { invitation, acceptUrl });
}
__name(handleCreateInvitation, "handleCreateInvitation");
async function handleListInvitations(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const workspaceId = c.req.param("workspaceId") ?? "";
  const res = await workspaceSvc.listInvitations(
    c.get("getSql")(),
    workspaceId,
    identity.clerkUserId
  );
  return writeJson(c, 200, {
    invitations: res.invitations,
    seatLimit: res.workspace.seatLimit,
    activeSeats: res.activeSeats,
    pendingInvites: res.pendingInvites
  });
}
__name(handleListInvitations, "handleListInvitations");
async function handleResendInvitation(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const workspaceId = c.req.param("workspaceId") ?? "";
  const inviteId = c.req.param("inviteId") ?? "";
  const { invitation, acceptUrl } = await workspaceSvc.resendInvitation(
    c.get("getSql")(),
    workspaceId,
    inviteId,
    identity.clerkUserId,
    c.get("requestId")
  );
  return writeJson(c, 200, { invitation, acceptUrl });
}
__name(handleResendInvitation, "handleResendInvitation");
async function handleRevokeInvitation(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const workspaceId = c.req.param("workspaceId") ?? "";
  const inviteId = c.req.param("inviteId") ?? "";
  const invitation = await workspaceSvc.revokeInvitation(
    c.get("getSql")(),
    workspaceId,
    inviteId,
    identity.clerkUserId,
    c.get("requestId")
  );
  return writeJson(c, 200, { invitation });
}
__name(handleRevokeInvitation, "handleRevokeInvitation");
async function handlePreviewInvitation(c) {
  const token = (c.req.query("token") ?? "").trim();
  if (!token) throw badRequest("token query parameter is required.");
  const preview = await workspaceSvc.previewInvitation(c.get("getSql")(), token);
  return writeJson(c, 200, preview);
}
__name(handlePreviewInvitation, "handlePreviewInvitation");
async function handleAcceptInvitation(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const req = await decodeAndValidate(c.req.raw, tokenBodySchema, c.get("config").maxBodyBytes);
  const { workspace, role } = await workspaceSvc.acceptInvitation(
    c.get("getSql")(),
    c.env.CACHE_KV,
    req.token,
    identity,
    c.get("requestId")
  );
  return writeJson(c, 200, { joined: true, workspace, role });
}
__name(handleAcceptInvitation, "handleAcceptInvitation");
async function handleDeclineInvitation(c) {
  const req = await decodeAndValidate(c.req.raw, tokenBodySchema, c.get("config").maxBodyBytes);
  await workspaceSvc.declineInvitation(c.get("getSql")(), req.token);
  return writeJson(c, 200, { declined: true });
}
__name(handleDeclineInvitation, "handleDeclineInvitation");
async function handleListMembers(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const workspaceId = c.req.param("workspaceId") ?? "";
  const members = await workspaceSvc.listMembers(
    c.get("getSql")(),
    workspaceId,
    identity.clerkUserId
  );
  return writeJson(c, 200, { members });
}
__name(handleListMembers, "handleListMembers");
async function handleUpdateMemberRole(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const workspaceId = c.req.param("workspaceId") ?? "";
  const memberId = c.req.param("memberId") ?? "";
  const req = await decodeAndValidate(
    c.req.raw,
    updateMemberRoleSchema,
    c.get("config").maxBodyBytes
  );
  const member = await workspaceSvc.updateMemberRole(
    c.get("getSql")(),
    c.env.CACHE_KV,
    workspaceId,
    memberId,
    identity.clerkUserId,
    req.role,
    c.get("requestId")
  );
  return writeJson(c, 200, { member });
}
__name(handleUpdateMemberRole, "handleUpdateMemberRole");
async function handleRemoveMember(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const workspaceId = c.req.param("workspaceId") ?? "";
  const memberId = c.req.param("memberId") ?? "";
  await workspaceSvc.removeMember(
    c.get("getSql")(),
    c.env.CACHE_KV,
    workspaceId,
    memberId,
    identity.clerkUserId,
    c.get("requestId")
  );
  return writeNoContent(c);
}
__name(handleRemoveMember, "handleRemoveMember");
async function handleLeaveWorkspace(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const workspaceId = c.req.param("workspaceId") ?? "";
  await workspaceSvc.leaveWorkspace(
    c.get("getSql")(),
    c.env.CACHE_KV,
    workspaceId,
    identity.clerkUserId,
    c.get("requestId")
  );
  return writeJson(c, 200, { left: true });
}
__name(handleLeaveWorkspace, "handleLeaveWorkspace");
async function handleTransferAdmin(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const workspaceId = c.req.param("workspaceId") ?? "";
  const req = await decodeAndValidate(
    c.req.raw,
    transferAdminSchema,
    c.get("config").maxBodyBytes
  );
  const workspace = await workspaceSvc.transferAdmin(
    c.get("getSql")(),
    c.env.CACHE_KV,
    workspaceId,
    identity.clerkUserId,
    req.targetUserId,
    req.confirmSlug,
    c.get("requestId")
  );
  return writeJson(c, 200, { transferred: true, workspace });
}
__name(handleTransferAdmin, "handleTransferAdmin");
async function handleListAuditLogs(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const workspaceId = c.req.param("workspaceId") ?? "";
  const { limit, offset } = parseOffsetPage(new URL(c.req.url), 20, 100);
  const logs = await workspaceSvc.listAuditLogs(
    c.get("getSql")(),
    workspaceId,
    identity.clerkUserId,
    limit,
    offset
  );
  return writeJson(c, 200, { logs, total: logs.length, limit, offset });
}
__name(handleListAuditLogs, "handleListAuditLogs");
var createOrgAliasSchema = external_exports.object({
  name: external_exports.string().min(1),
  slug: external_exports.string().optional().default("")
});
var addOrgMemberAliasSchema = external_exports.object({
  identifier: external_exports.string().min(1),
  role: external_exports.enum(["editor", "viewer"]).optional().default("editor")
});
var updateOrgMemberStatusSchema = external_exports.object({
  status: external_exports.enum(["active", "suspended"])
});
async function handleListOrgsAlias(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const summaries = await workspaceSvc.listForUser(c.get("getSql")(), identity);
  const organizations = summaries.filter((s) => s.workspace.type === "enterprise").map((s) => ({
    id: s.workspace.id,
    name: s.workspace.name,
    slug: s.workspace.slug,
    adminUserId: s.workspace.ownerUserId,
    billingStatus: s.workspace.subscriptionStatus,
    role: s.role,
    status: "active",
    createdAt: s.workspace.createdAt,
    updatedAt: s.workspace.updatedAt
  }));
  return writeJson(c, 200, { organizations });
}
__name(handleListOrgsAlias, "handleListOrgsAlias");
async function handleCreateOrgAlias(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const cfg = c.get("config");
  const req = await decodeAndValidate(
    c.req.raw,
    createOrgAliasSchema,
    cfg.maxBodyBytes
  );
  const sql = c.get("getSql")();
  if (!cfg.adminUserIds.includes(identity.clerkUserId)) {
    const profileRows = await withWorkspaceTx(sql, { userId: identity.clerkUserId }, async (tx) => {
      return await tx`
        SELECT COALESCE(plan_tier, 'free') AS plan_tier
        FROM public.profiles
        WHERE id = ${identity.clerkUserId}
        LIMIT 1
      `;
    });
    if ((profileRows[0]?.plan_tier ?? "free") !== "enterprise") {
      throw forbidden(
        ErrorCodes.PlanUpgrade,
        "Creating an organization requires an Enterprise plan."
      );
    }
  }
  const { workspace } = await workspaceSvc.provisionBilling(
    sql,
    c.env.CACHE_KV,
    identity,
    {
      plan: "enterprise",
      organizationName: req.name.trim(),
      seatLimit: 5,
      requestId: c.get("requestId")
    }
  );
  return writeJson(c, 201, {
    organization: {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      adminUserId: workspace.ownerUserId,
      billingStatus: workspace.subscriptionStatus,
      role: "admin",
      status: "active",
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt
    }
  });
}
__name(handleCreateOrgAlias, "handleCreateOrgAlias");
async function handleListOrgMembersAlias(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = c.req.param("id") ?? "";
  const members = await workspaceSvc.listMembers(
    c.get("getSql")(),
    orgId,
    identity.clerkUserId
  );
  return writeJson(c, 200, { members });
}
__name(handleListOrgMembersAlias, "handleListOrgMembersAlias");
async function handleAddOrgMemberAlias(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = c.req.param("id") ?? "";
  const req = await decodeAndValidate(
    c.req.raw,
    addOrgMemberAliasSchema,
    c.get("config").maxBodyBytes
  );
  const { invitation } = await workspaceSvc.createInvitation(
    c.get("getSql")(),
    orgId,
    identity,
    req.identifier,
    req.role ?? "editor",
    c.get("requestId")
  );
  return writeJson(c, 201, {
    member: {
      id: invitation.id,
      orgId,
      userId: invitation.email,
      email: invitation.email,
      role: invitation.role,
      status: "pending"
    }
  });
}
__name(handleAddOrgMemberAlias, "handleAddOrgMemberAlias");
async function handleUpdateOrgMemberRoleAlias(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = c.req.param("id") ?? "";
  const memberId = c.req.param("uid") ?? "";
  const req = await decodeAndValidate(
    c.req.raw,
    updateMemberRoleSchema,
    c.get("config").maxBodyBytes
  );
  const member = await workspaceSvc.updateMemberRole(
    c.get("getSql")(),
    c.env.CACHE_KV,
    orgId,
    memberId,
    identity.clerkUserId,
    req.role,
    c.get("requestId")
  );
  return writeJson(c, 200, { member });
}
__name(handleUpdateOrgMemberRoleAlias, "handleUpdateOrgMemberRoleAlias");
async function handleUpdateOrgMemberStatusAlias(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = c.req.param("id") ?? "";
  const memberId = c.req.param("uid") ?? "";
  const req = await decodeAndValidate(
    c.req.raw,
    updateOrgMemberStatusSchema,
    c.get("config").maxBodyBytes
  );
  const { updated, revokedKeyHashes } = await withWorkspaceTx(
    c.get("getSql")(),
    { userId: identity.clerkUserId, workspaceId: orgId },
    async (tx) => {
      const { workspace } = await workspaceSvc.authorize(
        tx,
        orgId,
        identity.clerkUserId,
        "members:manage",
        true
      );
      if (memberId === workspace.ownerUserId) {
        throw badRequest("Cannot suspend the organization owner.");
      }
      const rows = await tx`
        UPDATE public.workspace_members
        SET status = ${req.status}
        WHERE workspace_id = ${orgId}::uuid
          AND (id::text = ${memberId} OR user_id = ${memberId})
          AND user_id <> ${workspace.ownerUserId}
        RETURNING id::text AS id, user_id, role, status
      `;
      const row = rows[0];
      if (!row) throw badRequest("Organization member not found.");
      const hashes = req.status === "suspended" ? await revokeCreatorKeysInWorkspace(tx, orgId, row.user_id, identity.clerkUserId) : [];
      return { updated: row, revokedKeyHashes: hashes };
    }
  );
  await Promise.all([
    invalidateUserAuthCache(c.env.CACHE_KV, updated.user_id, [orgId]),
    ...revokedKeyHashes.map((h) => invalidateApiKeyCache(h))
  ]);
  return writeJson(c, 200, { member: updated });
}
__name(handleUpdateOrgMemberStatusAlias, "handleUpdateOrgMemberStatusAlias");
async function handleRemoveOrgMemberAlias(c) {
  const identity = requireAuthIdentity(c.get("identity"));
  const orgId = c.req.param("id") ?? "";
  const memberId = c.req.param("uid") ?? "";
  await workspaceSvc.removeMember(
    c.get("getSql")(),
    c.env.CACHE_KV,
    orgId,
    memberId,
    identity.clerkUserId,
    c.get("requestId")
  );
  return writeNoContent(c);
}
__name(handleRemoveOrgMemberAlias, "handleRemoveOrgMemberAlias");

// src/http/middleware/corsSecurity.ts
function buildAllowedOrigins(cfg) {
  const allowed = /* @__PURE__ */ new Set();
  if (cfg.env !== "production") {
    allowed.add("http://localhost:5173");
    allowed.add("http://127.0.0.1:5173");
  }
  if (cfg.appOrigin) {
    allowed.add(cfg.appOrigin.replace(/\/+$/, ""));
  }
  for (const origin of cfg.corsAllowedOrigins) {
    const trimmed = origin.trim().replace(/\/+$/, "");
    if (trimmed) allowed.add(trimmed);
  }
  return allowed;
}
__name(buildAllowedOrigins, "buildAllowedOrigins");
var corsSecurityMiddleware = /* @__PURE__ */ __name(async (c, next) => {
  const cfg = c.get("config");
  const allowed = buildAllowedOrigins(cfg);
  const path = new URL(c.req.url).pathname;
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "SAMEORIGIN");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (cfg.env === "production") {
    c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (c.req.header("authorization") || path.startsWith("/api/auth") || path.startsWith("/api/v1/auth") || path.startsWith("/api/workspaces") || path.startsWith("/api/orgs") || path.startsWith("/api/billing") || path.startsWith("/api/developer") || path.startsWith("/api/privacy")) {
    c.header("Cache-Control", "private, no-store, max-age=0");
    c.header("Pragma", "no-cache");
  }
  c.header("Vary", "Origin");
  const rawOrigin = (c.req.header("origin") ?? "").trim().replace(/\/+$/, "");
  const origin = rawOrigin && rawOrigin !== "null" && rawOrigin !== "*" ? rawOrigin : "";
  if (origin && allowed.has(origin)) {
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Credentials", "true");
    c.header(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type, X-Org-Id, X-Workspace-Id, X-API-Key, X-Request-ID, If-Match, Idempotency-Key"
    );
    c.header(
      "Access-Control-Expose-Headers",
      "ETag, X-Request-ID, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset"
    );
    c.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  }
  if (c.req.method === "OPTIONS") {
    c.header("Access-Control-Max-Age", "86400");
    return c.body(null, 204);
  }
  await next();
}, "corsSecurityMiddleware");

// src/http/middleware/clerkAuth.ts
var STATE_CHANGING_METHODS = /* @__PURE__ */ new Set(["POST", "PUT", "PATCH", "DELETE"]);
function isCookieOnlyAuth(headers) {
  const auth = headers.get("authorization") ?? "";
  if (auth.startsWith("Bearer ")) return false;
  const cookieHeader = headers.get("cookie") ?? "";
  return cookieHeader.includes("__session=");
}
__name(isCookieOnlyAuth, "isCookieOnlyAuth");
function isCookieCsrfAllowed(headers, method, cfg) {
  if (!STATE_CHANGING_METHODS.has(method.toUpperCase())) return true;
  if (!isCookieOnlyAuth(headers)) return true;
  const secFetchSite = (headers.get("sec-fetch-site") ?? "").trim().toLowerCase();
  if (secFetchSite === "cross-site") return false;
  const origin = (headers.get("origin") ?? "").trim().replace(/\/+$/, "");
  if (!origin || origin === "null") return false;
  const allowed = buildAllowedOrigins(cfg);
  return allowed.has(origin);
}
__name(isCookieCsrfAllowed, "isCookieCsrfAllowed");
async function isIdentityRevoked(kv, sessionId, userId) {
  if (!kv) return false;
  try {
    const checks = [];
    if (sessionId) checks.push(kv.get(`revoked_sid:${sessionId}`));
    if (userId) checks.push(kv.get(`revoked_uid:${userId}`));
    if (checks.length === 0) return false;
    const results = await Promise.all(checks);
    return results.some((v) => v !== null);
  } catch {
    return false;
  }
}
__name(isIdentityRevoked, "isIdentityRevoked");
function optionalClerkAuth(verifier) {
  return async (c, next) => {
    const token = extractBearerOrSessionToken(c.req.raw.headers);
    if (token) {
      const result = await verifier.verifyTokenDetailed(token);
      if (result.ok && result.identity) {
        const revoked = await isIdentityRevoked(
          c.env.CACHE_KV,
          result.identity.sessionId,
          result.identity.clerkUserId
        );
        if (revoked) {
          c.set("authResult", { ok: false, reason: "revoked" });
        } else {
          c.set("authResult", result);
          c.set("identity", result.identity);
        }
      } else {
        c.set("authResult", result);
      }
    }
    await next();
  };
}
__name(optionalClerkAuth, "optionalClerkAuth");
function requireClerkAuth(verifier) {
  return async (c, next) => {
    if (c.get("identity")?.clerkUserId) {
      if (!isCookieCsrfAllowed(c.req.raw.headers, c.req.method, c.get("config"))) {
        return writeError(
          c,
          new AppError({
            status: 403,
            code: ErrorCodes.CSRFMismatch,
            message: "Cross-site cookie mutation rejected."
          })
        );
      }
      c.header("Cache-Control", "no-store");
      await next();
      return;
    }
    const token = extractBearerOrSessionToken(c.req.raw.headers);
    if (!token) {
      return writeError(c, unauthorized());
    }
    if (!isCookieCsrfAllowed(c.req.raw.headers, c.req.method, c.get("config"))) {
      return writeError(
        c,
        new AppError({
          status: 403,
          code: ErrorCodes.CSRFMismatch,
          message: "Cross-site cookie mutation rejected."
        })
      );
    }
    const result = c.get("authResult") ?? await verifier.verifyTokenDetailed(token);
    if (result.ok && result.identity) {
      const revoked = await isIdentityRevoked(
        c.env.CACHE_KV,
        result.identity.sessionId,
        result.identity.clerkUserId
      );
      if (revoked) {
        return writeError(
          c,
          new AppError({
            status: 401,
            code: ErrorCodes.AuthSessionRevoked,
            message: "Your session has been revoked. Please sign in again."
          })
        );
      }
      c.set("identity", result.identity);
      c.header("Cache-Control", "no-store");
      await next();
      return;
    }
    if (result.reason === "revoked") {
      return writeError(
        c,
        new AppError({
          status: 401,
          code: ErrorCodes.AuthSessionRevoked,
          message: "Your session has been revoked. Please sign in again."
        })
      );
    }
    if (result.reason === "expired") {
      return writeError(
        c,
        new AppError({
          status: 401,
          code: ErrorCodes.AuthTokenExpired,
          message: "Your session expired. Please refresh or sign in again."
        })
      );
    }
    return writeError(
      c,
      new AppError({
        status: 401,
        code: ErrorCodes.AuthInvalidSignature,
        message: "Invalid authentication credentials."
      })
    );
  };
}
__name(requireClerkAuth, "requireClerkAuth");

// src/http/middleware/logger.ts
var accessLoggerMiddleware = /* @__PURE__ */ __name(async (c, next) => {
  const start = performance.now();
  await next();
  const latencyMs = Math.round((performance.now() - start) * 10) / 10;
  const status = c.res.status;
  const identity = c.get("identity");
  const stages = c.get("stages");
  const errorSummary = c.get("errorSummary");
  const isSlow = latencyMs >= 300 && status !== 499;
  const attrs = {
    request_id: c.get("requestId") ?? "",
    method: c.req.method,
    path: new URL(c.req.url).pathname,
    status,
    latency_ms: latencyMs,
    ...identity?.clerkUserId ? { user_id: identity.clerkUserId } : {},
    ...status >= 400 && errorSummary ? { err: errorSummary } : {},
    ...isSlow ? { slow: true } : {},
    ...stages ? stages.toAttrs() : {}
  };
  if (status >= 500) {
    logStructured("error", "http_request", attrs);
  } else if (status === 401 || status === 404 || status === 499) {
    logStructured("debug", "http_request", attrs);
  } else if (isSlow || status >= 400) {
    logStructured("warn", "http_request", attrs);
  } else {
    logStructured("info", "http_request", attrs);
  }
}, "accessLoggerMiddleware");

// src/http/middleware/recover.ts
var recoverMiddleware = /* @__PURE__ */ __name(async (c, next) => {
  try {
    await next();
  } catch (err) {
    return writeError(c, err);
  }
}, "recoverMiddleware");

// src/http/middleware/requestId.ts
var requestIdMiddleware = /* @__PURE__ */ __name(async (c, next) => {
  const incoming = c.req.header("x-request-id")?.trim();
  const id = incoming && incoming.length <= 128 ? incoming : newUUIDv4();
  c.set("requestId", id);
  c.header("X-Request-ID", id);
  await next();
}, "requestIdMiddleware");

// src/platform/r2/client.ts
var R2Client = class {
  static {
    __name(this, "R2Client");
  }
  bucket;
  presigner;
  bucketName;
  constructor(bucket, cfg) {
    this.bucket = bucket;
    this.bucketName = cfg.r2BucketName;
    this.presigner = new R2Presigner(cfg);
  }
  hasBucket() {
    return Boolean(this.bucket);
  }
  isPresignConfigured() {
    return this.presigner.isConfigured();
  }
  publicUrl(key) {
    return this.presigner.publicUrl(key);
  }
  async putObject(key, body, contentType) {
    if (!this.bucket) throw new Error("R2_BUCKET binding is not configured");
    await this.bucket.put(key, body, {
      httpMetadata: { contentType }
    });
  }
  async getObject(key) {
    if (!this.bucket) throw new Error("R2_BUCKET binding is not configured");
    return this.bucket.get(key);
  }
  async getObjectRange(key, rangeHeader) {
    if (!this.bucket) throw new Error("R2_BUCKET binding is not configured");
    const match2 = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match2) return this.bucket.get(key);
    const startRaw = match2[1];
    const endRaw = match2[2];
    if (startRaw && endRaw) {
      const offset = Number.parseInt(startRaw, 10);
      const end = Number.parseInt(endRaw, 10);
      if (Number.isFinite(offset) && Number.isFinite(end) && end >= offset) {
        return this.bucket.get(key, { range: { offset, length: end - offset + 1 } });
      }
    } else if (startRaw) {
      const offset = Number.parseInt(startRaw, 10);
      if (Number.isFinite(offset)) {
        return this.bucket.get(key, { range: { offset } });
      }
    } else if (endRaw) {
      const suffix = Number.parseInt(endRaw, 10);
      if (Number.isFinite(suffix) && suffix > 0) {
        return this.bucket.get(key, { range: { suffix } });
      }
    }
    return this.bucket.get(key);
  }
  async headObject(key) {
    if (!this.bucket) throw new Error("R2_BUCKET binding is not configured");
    return this.bucket.head(key);
  }
  async deleteObject(key) {
    if (!this.bucket) throw new Error("R2_BUCKET binding is not configured");
    await this.bucket.delete(key);
  }
  async deleteObjects(keys) {
    if (!this.bucket || keys.length === 0) return;
    const chunkSize = 1e3;
    for (let i = 0; i < keys.length; i += chunkSize) {
      await this.bucket.delete(keys.slice(i, i + chunkSize));
    }
  }
  async deletePrefix(prefix) {
    if (!this.bucket || !prefix) return 0;
    let cursor;
    let deleted = 0;
    do {
      const listed = await this.bucket.list({ prefix, cursor, limit: 1e3 });
      const keys = listed.objects.map((o) => o.key);
      if (keys.length > 0) {
        await this.bucket.delete(keys);
        deleted += keys.length;
      }
      cursor = listed.truncated ? listed.cursor : void 0;
    } while (cursor);
    return deleted;
  }
  presignPutObject(key, contentType, sizeBytes, ttlSeconds = 900) {
    return this.presigner.presignPutObject(key, contentType, sizeBytes, ttlSeconds);
  }
  presignGetObject(key, ttlSeconds = 900) {
    return this.presigner.presignGetObject(key, ttlSeconds);
  }
};

// src/index.ts
var cachedVerifierKey = "";
var cachedVerifier = null;
function getClerkVerifier(cfg) {
  const key = `${cfg.clerkIssuerUrl}|${cfg.clerkJwksUrl}|${cfg.clerkAuthorizedParties.join(",")}`;
  if (!cachedVerifier || cachedVerifierKey !== key) {
    cachedVerifier = new ClerkJwtVerifier(cfg);
    cachedVerifierKey = key;
  }
  return cachedVerifier;
}
__name(getClerkVerifier, "getClerkVerifier");
function createApp() {
  const app2 = new Hono3();
  app2.use("*", async (c, next) => {
    const cfg = loadConfig(c.env);
    c.set("config", cfg);
    c.set("stages", createStageRecorder());
    c.set("r2", new R2Client(c.env.R2_BUCKET, cfg));
    let sql = null;
    c.set("getSql", () => {
      if (!sql) {
        sql = createPostgresClient(c.env.HYPERDRIVE.connectionString);
      }
      return sql;
    });
    try {
      await next();
    } finally {
      if (sql) {
        let execCtx;
        try {
          execCtx = c.executionCtx;
        } catch {
          execCtx = void 0;
        }
        scheduleClientClose(execCtx, sql);
      }
    }
  });
  app2.use("*", requestIdMiddleware);
  app2.use("*", recoverMiddleware);
  app2.use("*", corsSecurityMiddleware);
  app2.use("*", async (c, next) => {
    if (c.req.method === "OPTIONS") {
      await next();
      return;
    }
    const pathname = new URL(c.req.url).pathname;
    if (pathname === "/healthz" || pathname === "/readyz" || pathname === "/api/plans" || pathname.startsWith("/webhooks/")) {
      await next();
      return;
    }
    return optionalApiKeyAuth(c, async () => {
      if (c.get("apiKey")) {
        await next();
        return;
      }
      const verifier = getClerkVerifier(c.get("config"));
      await optionalClerkAuth(verifier)(c, next);
    });
  });
  app2.use("*", accessLoggerMiddleware);
  const authRequired = /* @__PURE__ */ __name(async (c, next) => {
    const verifier = getClerkVerifier(c.get("config"));
    return requireClerkAuth(verifier)(c, next);
  }, "authRequired");
  const stdRateLimit = createRateLimitMiddleware("std", 120, 60);
  const sensitiveRateLimit = createRateLimitMiddleware("sensitive", 15, 60);
  app2.get(
    "/",
    (c) => writeJson(c, 200, {
      service: "flipverse-worker-api",
      status: "ok",
      health: "/healthz",
      ready: "/readyz"
    })
  );
  app2.get("/healthz", handleLiveness);
  app2.get("/readyz", handleReadiness);
  app2.get("/api/health", handleHealth);
  app2.get("/api/storage/status", authRequired, handleStorageStatus);
  app2.post("/api/security/verify-turnstile", sensitiveRateLimit, handleVerifyTurnstile);
  app2.use("/api/auth/*", blockApiKeySessionOnly);
  app2.get("/api/auth/me", authRequired, handleGetMeAccess);
  app2.get("/api/auth/me/access", authRequired, handleGetMeAccess);
  app2.delete("/api/auth/account", authRequired, handleDeleteAccount);
  app2.get("/api/v1/auth/me", authRequired, handleGetMeAccess);
  app2.get("/api/v1/auth/oauth/:provider", authRequired, handleGetOAuthConnection);
  app2.get("/api/invitations/preview", sensitiveRateLimit, handlePreviewInvitation);
  app2.post("/api/invitations/decline", sensitiveRateLimit, handleDeclineInvitation);
  app2.post("/api/invitations/accept", authRequired, handleAcceptInvitation);
  app2.use("/api/workspaces", authRequired, stdRateLimit);
  app2.use("/api/workspaces/*", authRequired, stdRateLimit);
  app2.use("/api/workspaces/:workspaceId/members", blockApiKeySessionOnly);
  app2.use("/api/workspaces/:workspaceId/members/*", blockApiKeySessionOnly);
  app2.use("/api/workspaces/:workspaceId/invitations", blockApiKeySessionOnly);
  app2.use("/api/workspaces/:workspaceId/invitations/*", blockApiKeySessionOnly);
  app2.use("/api/workspaces/:workspaceId/transfer-admin", blockApiKeySessionOnly);
  app2.get("/api/workspaces", handleListWorkspaces);
  app2.post("/api/workspaces/provision-billing", handleProvisionBilling);
  app2.get("/api/workspaces/:workspaceId/members", handleListMembers);
  app2.patch("/api/workspaces/:workspaceId/members/:memberId", handleUpdateMemberRole);
  app2.delete("/api/workspaces/:workspaceId/members/:memberId", handleRemoveMember);
  app2.post("/api/workspaces/:workspaceId/leave", handleLeaveWorkspace);
  app2.post("/api/workspaces/:workspaceId/transfer-admin", handleTransferAdmin);
  app2.get("/api/workspaces/:workspaceId/invitations", handleListInvitations);
  app2.post("/api/workspaces/:workspaceId/invitations", handleCreateInvitation);
  app2.post("/api/workspaces/:workspaceId/invitations/:inviteId/resend", handleResendInvitation);
  app2.delete("/api/workspaces/:workspaceId/invitations/:inviteId", handleRevokeInvitation);
  app2.get("/api/workspaces/:workspaceId/audit-logs", handleListAuditLogs);
  app2.use("/api/orgs", blockApiKeySessionOnly, authRequired, stdRateLimit);
  app2.use("/api/orgs/*", blockApiKeySessionOnly, authRequired, stdRateLimit);
  app2.get("/api/orgs", handleListOrgsAlias);
  app2.post("/api/orgs", handleCreateOrgAlias);
  app2.get("/api/orgs/:id/members", handleListOrgMembersAlias);
  app2.post("/api/orgs/:id/members", handleAddOrgMemberAlias);
  app2.patch("/api/orgs/:id/members/:uid", handleUpdateOrgMemberRoleAlias);
  app2.patch("/api/orgs/:id/members/:uid/status", handleUpdateOrgMemberStatusAlias);
  app2.delete("/api/orgs/:id/members/:uid", handleRemoveOrgMemberAlias);
  app2.get("/api/plans", handleGetPlans);
  app2.get("/api/billing/plans", handleGetBillingPlans);
  app2.get("/api/billing/overview", authRequired, handleGetBillingOverview);
  app2.post("/api/billing/subscribe", authRequired, sensitiveRateLimit, handleBillingSubscribe);
  app2.post("/api/billing/verify", authRequired, sensitiveRateLimit, handleBillingVerify);
  app2.post("/api/billing/change-plan", authRequired, sensitiveRateLimit, handleBillingChangePlan);
  app2.post("/api/billing/cancel", authRequired, sensitiveRateLimit, handleBillingCancel);
  app2.post("/api/analytics/ingest", sensitiveRateLimit, handleAnalyticsIngest);
  app2.post("/api/analytics/flush", authRequired, handleAnalyticsFlush);
  app2.get("/api/jobs/:jobId", authRequired, handleGetJobStatus);
  app2.use("/api/developer/keys", blockApiKeySessionOnly, authRequired, stdRateLimit);
  app2.use("/api/developer/keys/*", blockApiKeySessionOnly, authRequired, stdRateLimit);
  app2.use("/api/developer/*", authRequired, stdRateLimit);
  app2.get("/api/developer/keys", handleListDeveloperKeys);
  app2.post("/api/developer/keys", handleCreateDeveloperKey);
  app2.post("/api/developer/keys/:keyId/rotate", handleRotateDeveloperKey);
  app2.delete("/api/developer/keys/:keyId", handleDeleteDeveloperKey);
  app2.get("/api/developer/webhooks", handleListDeveloperWebhooks);
  app2.post("/api/developer/webhooks", handleCreateDeveloperWebhook);
  app2.delete("/api/developer/webhooks/:webhookId", handleDeleteDeveloperWebhook);
  app2.get("/api/custom-domains/resolve", handleResolveCustomDomain);
  app2.post("/api/custom-domains", authRequired, stdRateLimit, handleAddCustomDomain);
  app2.get("/api/custom-domains/:domain/status", authRequired, handleGetCustomDomainStatus);
  app2.delete("/api/custom-domains/:domain", authRequired, handleDeleteCustomDomain);
  app2.post("/api/upload", authRequired, sensitiveRateLimit, handleDirectUpload);
  app2.post("/api/uploads/presign", authRequired, stdRateLimit, handleLegacyPresignUpload);
  app2.post("/api/ebooks/uploads/presign", authRequired, stdRateLimit, handleEbookPresign);
  app2.post("/api/ebooks/uploads/complete", authRequired, stdRateLimit, handleEbookUploadComplete);
  app2.get("/api/assets/r2/*", handleGetR2Asset);
  for (const base of ["/api/flipbooks", "/api/ebooks"]) {
    app2.get(base, handleListFlipbooks);
    app2.post(base, authRequired, stdRateLimit, handleCreateFlipbook);
    app2.post(`${base}/bulk-delete`, authRequired, stdRateLimit, handleBulkDeleteFlipbooks);
    app2.get(`${base}/:id`, handleGetFlipbook);
    app2.put(`${base}/:id`, authRequired, stdRateLimit, handleUpdateFlipbook);
    app2.patch(`${base}/:id`, authRequired, stdRateLimit, handleUpdateFlipbook);
    app2.delete(`${base}/:id`, authRequired, stdRateLimit, handleDeleteFlipbook);
    app2.post(`${base}/:id/duplicate`, authRequired, stdRateLimit, handleDuplicateFlipbook);
    app2.get(`${base}/:id/editor`, authRequired, handleGetEditor);
    app2.patch(`${base}/:id/editor-config`, authRequired, handlePatchEditorConfig);
    app2.patch(`${base}/:id/style`, authRequired, handlePatchStyle);
    app2.patch(`${base}/:id/publish-settings`, authRequired, handlePatchPublishSettings);
    app2.patch(`${base}/:id/pages`, authRequired, handlePatchPages);
    app2.patch(`${base}/:id/password`, authRequired, handlePatchPassword);
    app2.patch(`${base}/:id/lead-form`, authRequired, handlePatchLeadForm);
    app2.patch(`${base}/:id/reader-input`, authRequired, handlePatchReaderInput);
    app2.patch(`${base}/:id/organize`, authRequired, handlePatchEbookOrganize);
    app2.get(`${base}/:id/leads`, authRequired, handleListLeads);
    app2.post(`${base}/:id/lead`, sensitiveRateLimit, handlePostLead);
    app2.get(`${base}/:id/reader-inputs`, authRequired, handleListReaderInputs);
    app2.post(`${base}/:id/reader-inputs`, sensitiveRateLimit, handlePostReaderInput);
    app2.post(`${base}/:id/interactions`, authRequired, handleCreateInteraction);
    app2.patch(`${base}/:id/interactions/:interactionId`, authRequired, handleUpdateInteraction);
    app2.delete(`${base}/:id/interactions/:interactionId`, authRequired, handleDeleteInteraction);
    app2.get(`${base}/:id/reader-state`, handleGetReaderState);
    app2.put(`${base}/:id/reader-state`, authRequired, handlePutReaderState);
    app2.post(`${base}/:id/enqueue`, authRequired, stdRateLimit, handleEnqueueConversion);
    app2.get(`${base}/:id/analytics`, authRequired, handleGetFlipbookAnalytics);
    app2.post(`${base}/:id/ai-summary`, sensitiveRateLimit, handleAiSummary);
    app2.post(`${base}/:id/ai-chat`, sensitiveRateLimit, handleAiChat);
    app2.get(`${base}/:id/custom-domains`, authRequired, handleListFlipbookCustomDomains);
  }
  app2.post("/api/ebooks/:id/sync-r2", authRequired, stdRateLimit, handleSyncEbookR2);
  app2.post("/api/ebooks/:id/replace-pdf", authRequired, sensitiveRateLimit, handleReplacePdf);
  app2.post("/api/ebooks/:id/assets", authRequired, stdRateLimit, handleUploadEditorAsset);
  app2.post("/api/shared/:shareToken/leads", sensitiveRateLimit, handlePostLead);
  app2.post("/api/shared/:shareToken/reader-inputs", sensitiveRateLimit, handlePostReaderInput);
  app2.post("/webhooks/clerk", handleClerkWebhook);
  app2.post("/api/webhooks/clerk", handleClerkWebhook);
  app2.post("/webhooks/razorpay", handleRazorpayWebhook);
  app2.post("/api/webhooks/razorpay", handleRazorpayWebhook);
  app2.get("/api/webhooks/dead-letters", authRequired, handleListWebhookDeadLetters);
  app2.use("/api/privacy/*", blockApiKeySessionOnly, authRequired, stdRateLimit);
  app2.post("/api/privacy/exports", handleRequestPrivacyExport);
  app2.get("/api/privacy/exports", handleListPrivacyExports);
  app2.get("/api/privacy/exports/:exportId", handleGetPrivacyExport);
  app2.get("/api/privacy/exports/:exportId/download", handleDownloadPrivacyExport);
  app2.get("/api/categories", authRequired, handleListCategories);
  app2.post("/api/categories", authRequired, handleCreateCategory);
  app2.patch("/api/categories/:id", authRequired, handleUpdateCategory);
  app2.delete("/api/categories/:id", authRequired, handleDeleteCategory);
  app2.get("/api/collections", authRequired, handleListCollections);
  app2.post("/api/collections", authRequired, handleCreateCollection);
  app2.post("/api/collections/move-ebooks", authRequired, handleMoveEbooks);
  app2.patch("/api/collections/:id", authRequired, handleUpdateCollection);
  app2.delete("/api/collections/:id", authRequired, handleDeleteCollection);
  app2.use("/api/v1/media/*", authRequired, stdRateLimit);
  app2.post("/api/v1/media/presign-upload", handleMediaPresignUpload);
  app2.post("/api/v1/media/:mediaId/confirm", handleMediaConfirmUpload);
  app2.get("/api/v1/media/:mediaId/download", handleMediaPresignDownload);
  app2.delete("/api/v1/media/:mediaId", handleMediaDelete);
  app2.use("/api/media", authRequired, stdRateLimit);
  app2.use("/api/media/*", authRequired, stdRateLimit);
  app2.get("/api/media", handleMediaVaultList);
  app2.post("/api/media/presign", handleMediaVaultPresign);
  app2.post("/api/media/complete", handleMediaVaultComplete);
  app2.delete("/api/media/:id", handleMediaVaultDelete);
  app2.post("/api/public/shares/:token/resolve", sensitiveRateLimit, handleResolveSharePost);
  app2.get("/api/shares/resolve/:token", handleResolveShare);
  app2.post("/api/shares/resolve/:token/unlock", sensitiveRateLimit, handleUnlockShare);
  app2.get("/api/shares", authRequired, handleListShares);
  app2.post("/api/shares", authRequired, handleCreateShare);
  app2.patch("/api/shares/:linkId", authRequired, handleUpdateShare);
  app2.delete("/api/shares/:linkId", authRequired, handleRevokeShare);
  app2.post("/api/shares/:linkId/revoke", authRequired, handleRevokeShare);
  app2.post("/api/shares/:linkId/rotate", authRequired, handleRotateShare);
  app2.post("/api/shares/:linkId/invites", authRequired, handleAddShareInvite);
  app2.delete("/api/shares/:linkId/invites/:email", authRequired, handleRemoveShareInvite);
  app2.get("/api/shared/:shareToken", handleResolveShare);
  app2.post("/api/shared/:shareToken/unlock", sensitiveRateLimit, handleUnlockShare);
  app2.get("/api/read/:token", handleResolveShare);
  app2.post("/api/read/:token/verify-passcode", sensitiveRateLimit, handleUnlockShare);
  app2.post("/api/ebooks/:id/share", authRequired, handleCreateShare);
  app2.post("/api/share-links/:linkId/revoke", authRequired, handleRevokeShare);
  app2.post("/api/flipbooks/:id/verify-passcode", sensitiveRateLimit, handleVerifyFlipbookPasscode);
  app2.post("/api/ebooks/:id/verify-passcode", sensitiveRateLimit, handleVerifyFlipbookPasscode);
  app2.get("/api/flipbooks/:id/share-links", authRequired, handleListFlipbookShareLinks);
  app2.post("/api/flipbooks/:id/share-links", authRequired, handleCreateShare);
  app2.get("/api/flipbooks/:id/grants", authRequired, handleListGrants);
  app2.post("/api/flipbooks/:id/grants", authRequired, handleAddGrant);
  app2.delete("/api/flipbooks/:id/grants/:grantId", authRequired, handleDeleteGrant);
  app2.get("/api/ebooks/:id/share-links", authRequired, handleListFlipbookShareLinks);
  app2.post("/api/ebooks/:id/share-links", authRequired, handleCreateShare);
  app2.get("/api/ebooks/:id/grants", authRequired, handleListGrants);
  app2.post("/api/ebooks/:id/grants", authRequired, handleAddGrant);
  app2.delete("/api/ebooks/:id/grants/:grantId", authRequired, handleDeleteGrant);
  app2.notFound((c) => writeError(c, notFound("The requested endpoint does not exist.")));
  app2.onError((err, c) => {
    if (err instanceof AppError) return writeError(c, err);
    return writeError(
      c,
      new AppError({
        status: 500,
        code: ErrorCodes.Internal,
        message: "An unexpected internal error occurred.",
        cause: err
      })
    );
  });
  return app2;
}
__name(createApp, "createApp");
var app = createApp();
async function runScheduledTask(cron, env, ctx) {
  const cfg = loadConfig(env);
  const r2 = new R2Client(env.R2_BUCKET, cfg);
  const sql = createPostgresClient(env.HYPERDRIVE.connectionString);
  try {
    if (cron === "0 * * * *") {
      await runCascadePurge(sql, r2);
    } else if (cron === "*/15 * * * *") {
      await runR2OrphanCleanup(sql, r2);
    } else {
      logStructured("info", "cron_tick_ignored", { cron });
    }
  } finally {
    scheduleClientClose(ctx, sql);
  }
}
__name(runScheduledTask, "runScheduledTask");
var index_default = {
  fetch(request, env, ctx) {
    return app.fetch(request, env, ctx);
  },
  async scheduled(controller, env, ctx) {
    logStructured("info", "cron_tick", {
      cron: controller.cron,
      scheduled_time: new Date(controller.scheduledTime).toISOString()
    });
    await runScheduledTask(controller.cron, env, ctx);
  }
};
export {
  createApp,
  index_default as default,
  runScheduledTask
};
/*! Bundled license information:

aws4fetch/dist/aws4fetch.esm.mjs:
  (**
   * @license MIT <https://opensource.org/licenses/MIT>
   * @copyright Michael Hart 2024
   *)
*/
//# sourceMappingURL=index.js.map
