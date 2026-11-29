"use strict";
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// apps/api/scripts/risk-candidate-entry.ts
var import_node_fs = require("node:fs");
var import_node_path = require("node:path");

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/external.js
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

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/util.js
var util;
(function(util2) {
  util2.assertEqual = (_) => {
  };
  function assertIs(_arg) {
  }
  util2.assertIs = assertIs;
  function assertNever(_x) {
    throw new Error();
  }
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
var getParsedType = (data) => {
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
};

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/ZodError.js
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
var quotelessJson = (obj) => {
  const json = JSON.stringify(obj, null, 2);
  return json.replace(/"([^"]+)":/g, "$1:");
};
var ZodError = class _ZodError extends Error {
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
    const processError = (error) => {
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
    };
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

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/locales/en.js
var errorMap = (issue, _ctx) => {
  let message;
  switch (issue.code) {
    case ZodIssueCode.invalid_type:
      if (issue.received === ZodParsedType.undefined) {
        message = "Required";
      } else {
        message = `Expected ${issue.expected}, received ${issue.received}`;
      }
      break;
    case ZodIssueCode.invalid_literal:
      message = `Invalid literal value, expected ${JSON.stringify(issue.expected, util.jsonStringifyReplacer)}`;
      break;
    case ZodIssueCode.unrecognized_keys:
      message = `Unrecognized key(s) in object: ${util.joinValues(issue.keys, ", ")}`;
      break;
    case ZodIssueCode.invalid_union:
      message = `Invalid input`;
      break;
    case ZodIssueCode.invalid_union_discriminator:
      message = `Invalid discriminator value. Expected ${util.joinValues(issue.options)}`;
      break;
    case ZodIssueCode.invalid_enum_value:
      message = `Invalid enum value. Expected ${util.joinValues(issue.options)}, received '${issue.received}'`;
      break;
    case ZodIssueCode.invalid_arguments:
      message = `Invalid function arguments`;
      break;
    case ZodIssueCode.invalid_return_type:
      message = `Invalid function return type`;
      break;
    case ZodIssueCode.invalid_date:
      message = `Invalid date`;
      break;
    case ZodIssueCode.invalid_string:
      if (typeof issue.validation === "object") {
        if ("includes" in issue.validation) {
          message = `Invalid input: must include "${issue.validation.includes}"`;
          if (typeof issue.validation.position === "number") {
            message = `${message} at one or more positions greater than or equal to ${issue.validation.position}`;
          }
        } else if ("startsWith" in issue.validation) {
          message = `Invalid input: must start with "${issue.validation.startsWith}"`;
        } else if ("endsWith" in issue.validation) {
          message = `Invalid input: must end with "${issue.validation.endsWith}"`;
        } else {
          util.assertNever(issue.validation);
        }
      } else if (issue.validation !== "regex") {
        message = `Invalid ${issue.validation}`;
      } else {
        message = "Invalid";
      }
      break;
    case ZodIssueCode.too_small:
      if (issue.type === "array")
        message = `Array must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `more than`} ${issue.minimum} element(s)`;
      else if (issue.type === "string")
        message = `String must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `over`} ${issue.minimum} character(s)`;
      else if (issue.type === "number")
        message = `Number must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${issue.minimum}`;
      else if (issue.type === "bigint")
        message = `Number must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${issue.minimum}`;
      else if (issue.type === "date")
        message = `Date must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${new Date(Number(issue.minimum))}`;
      else
        message = "Invalid input";
      break;
    case ZodIssueCode.too_big:
      if (issue.type === "array")
        message = `Array must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `less than`} ${issue.maximum} element(s)`;
      else if (issue.type === "string")
        message = `String must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `under`} ${issue.maximum} character(s)`;
      else if (issue.type === "number")
        message = `Number must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "bigint")
        message = `BigInt must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "date")
        message = `Date must be ${issue.exact ? `exactly` : issue.inclusive ? `smaller than or equal to` : `smaller than`} ${new Date(Number(issue.maximum))}`;
      else
        message = "Invalid input";
      break;
    case ZodIssueCode.custom:
      message = `Invalid input`;
      break;
    case ZodIssueCode.invalid_intersection_types:
      message = `Intersection results could not be merged`;
      break;
    case ZodIssueCode.not_multiple_of:
      message = `Number must be a multiple of ${issue.multipleOf}`;
      break;
    case ZodIssueCode.not_finite:
      message = "Number must be finite";
      break;
    default:
      message = _ctx.defaultError;
      util.assertNever(issue);
  }
  return { message };
};
var en_default = errorMap;

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/errors.js
var overrideErrorMap = en_default;
function setErrorMap(map) {
  overrideErrorMap = map;
}
function getErrorMap() {
  return overrideErrorMap;
}

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/parseUtil.js
var makeIssue = (params) => {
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
};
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
var ParseStatus = class _ParseStatus {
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
var DIRTY = (value) => ({ status: "dirty", value });
var OK = (value) => ({ status: "valid", value });
var isAborted = (x) => x.status === "aborted";
var isDirty = (x) => x.status === "dirty";
var isValid = (x) => x.status === "valid";
var isAsync = (x) => typeof Promise !== "undefined" && x instanceof Promise;

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/errorUtil.js
var errorUtil;
(function(errorUtil2) {
  errorUtil2.errToObj = (message) => typeof message === "string" ? { message } : message || {};
  errorUtil2.toString = (message) => typeof message === "string" ? message : message?.message;
})(errorUtil || (errorUtil = {}));

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/types.js
var ParseInputLazyPath = class {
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
var handleResult = (ctx, result) => {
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
};
function processCreateParams(params) {
  if (!params)
    return {};
  const { errorMap: errorMap2, invalid_type_error, required_error, description } = params;
  if (errorMap2 && (invalid_type_error || required_error)) {
    throw new Error(`Can't use "invalid_type_error" or "required_error" in conjunction with custom error map.`);
  }
  if (errorMap2)
    return { errorMap: errorMap2, description };
  const customMap = (iss, ctx) => {
    const { message } = params;
    if (iss.code === "invalid_enum_value") {
      return { message: message ?? ctx.defaultError };
    }
    if (typeof ctx.data === "undefined") {
      return { message: message ?? required_error ?? ctx.defaultError };
    }
    if (iss.code !== "invalid_type")
      return { message: ctx.defaultError };
    return { message: message ?? invalid_type_error ?? ctx.defaultError };
  };
  return { errorMap: customMap, description };
}
var ZodType = class {
  get description() {
    return this._def.description;
  }
  _getType(input2) {
    return getParsedType(input2.data);
  }
  _getOrReturnCtx(input2, ctx) {
    return ctx || {
      common: input2.parent.common,
      data: input2.data,
      parsedType: getParsedType(input2.data),
      schemaErrorMap: this._def.errorMap,
      path: input2.path,
      parent: input2.parent
    };
  }
  _processInputParams(input2) {
    return {
      status: new ParseStatus(),
      ctx: {
        common: input2.parent.common,
        data: input2.data,
        parsedType: getParsedType(input2.data),
        schemaErrorMap: this._def.errorMap,
        path: input2.path,
        parent: input2.parent
      }
    };
  }
  _parseSync(input2) {
    const result = this._parse(input2);
    if (isAsync(result)) {
      throw new Error("Synchronous parse encountered promise.");
    }
    return result;
  }
  _parseAsync(input2) {
    const result = this._parse(input2);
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
  refine(check, message) {
    const getIssueProperties = (val) => {
      if (typeof message === "string" || typeof message === "undefined") {
        return { message };
      } else if (typeof message === "function") {
        return message(val);
      } else {
        return message;
      }
    };
    return this._refinement((val, ctx) => {
      const result = check(val);
      const setError = () => ctx.addIssue({
        code: ZodIssueCode.custom,
        ...getIssueProperties(val)
      });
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
      validate: (data) => this["~validate"](data)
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
function timeRegex(args) {
  return new RegExp(`^${timeRegexSource(args)}$`);
}
function datetimeRegex(args) {
  let regex = `${dateRegexSource}T${timeRegexSource(args)}`;
  const opts = [];
  opts.push(args.local ? `Z?` : `Z`);
  if (args.offset)
    opts.push(`([+-]\\d{2}:?\\d{2})`);
  regex = `${regex}(${opts.join("|")})`;
  return new RegExp(`^${regex}$`);
}
function isValidIP(ip, version) {
  if ((version === "v4" || !version) && ipv4Regex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6Regex.test(ip)) {
    return true;
  }
  return false;
}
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
function isValidCidr(ip, version) {
  if ((version === "v4" || !version) && ipv4CidrRegex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6CidrRegex.test(ip)) {
    return true;
  }
  return false;
}
var ZodString = class _ZodString extends ZodType {
  _parse(input2) {
    if (this._def.coerce) {
      input2.data = String(input2.data);
    }
    const parsedType = this._getType(input2);
    if (parsedType !== ZodParsedType.string) {
      const ctx2 = this._getOrReturnCtx(input2);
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
        if (input2.data.length < check.value) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
        if (input2.data.length > check.value) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
        const tooBig = input2.data.length > check.value;
        const tooSmall = input2.data.length < check.value;
        if (tooBig || tooSmall) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
        if (!emailRegex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
        if (!emojiRegex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "emoji",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "uuid") {
        if (!uuidRegex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "uuid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "nanoid") {
        if (!nanoidRegex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "nanoid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid") {
        if (!cuidRegex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "cuid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid2") {
        if (!cuid2Regex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "cuid2",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ulid") {
        if (!ulidRegex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "ulid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "url") {
        try {
          new URL(input2.data);
        } catch {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "url",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "regex") {
        check.regex.lastIndex = 0;
        const testResult = check.regex.test(input2.data);
        if (!testResult) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "regex",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "trim") {
        input2.data = input2.data.trim();
      } else if (check.kind === "includes") {
        if (!input2.data.includes(check.value, check.position)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { includes: check.value, position: check.position },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "toLowerCase") {
        input2.data = input2.data.toLowerCase();
      } else if (check.kind === "toUpperCase") {
        input2.data = input2.data.toUpperCase();
      } else if (check.kind === "startsWith") {
        if (!input2.data.startsWith(check.value)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { startsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "endsWith") {
        if (!input2.data.endsWith(check.value)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { endsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "datetime") {
        const regex = datetimeRegex(check);
        if (!regex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "datetime",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "date") {
        const regex = dateRegex;
        if (!regex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "date",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "time") {
        const regex = timeRegex(check);
        if (!regex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "time",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "duration") {
        if (!durationRegex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "duration",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ip") {
        if (!isValidIP(input2.data, check.version)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "ip",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "jwt") {
        if (!isValidJWT(input2.data, check.alg)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "jwt",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cidr") {
        if (!isValidCidr(input2.data, check.version)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "cidr",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64") {
        if (!base64Regex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            validation: "base64",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64url") {
        if (!base64urlRegex.test(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
    return { status: status.value, value: input2.data };
  }
  _regex(regex, validation, message) {
    return this.refinement((data) => regex.test(data), {
      validation,
      code: ZodIssueCode.invalid_string,
      ...errorUtil.errToObj(message)
    });
  }
  _addCheck(check) {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  email(message) {
    return this._addCheck({ kind: "email", ...errorUtil.errToObj(message) });
  }
  url(message) {
    return this._addCheck({ kind: "url", ...errorUtil.errToObj(message) });
  }
  emoji(message) {
    return this._addCheck({ kind: "emoji", ...errorUtil.errToObj(message) });
  }
  uuid(message) {
    return this._addCheck({ kind: "uuid", ...errorUtil.errToObj(message) });
  }
  nanoid(message) {
    return this._addCheck({ kind: "nanoid", ...errorUtil.errToObj(message) });
  }
  cuid(message) {
    return this._addCheck({ kind: "cuid", ...errorUtil.errToObj(message) });
  }
  cuid2(message) {
    return this._addCheck({ kind: "cuid2", ...errorUtil.errToObj(message) });
  }
  ulid(message) {
    return this._addCheck({ kind: "ulid", ...errorUtil.errToObj(message) });
  }
  base64(message) {
    return this._addCheck({ kind: "base64", ...errorUtil.errToObj(message) });
  }
  base64url(message) {
    return this._addCheck({
      kind: "base64url",
      ...errorUtil.errToObj(message)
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
  date(message) {
    return this._addCheck({ kind: "date", message });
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
  duration(message) {
    return this._addCheck({ kind: "duration", ...errorUtil.errToObj(message) });
  }
  regex(regex, message) {
    return this._addCheck({
      kind: "regex",
      regex,
      ...errorUtil.errToObj(message)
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
  startsWith(value, message) {
    return this._addCheck({
      kind: "startsWith",
      value,
      ...errorUtil.errToObj(message)
    });
  }
  endsWith(value, message) {
    return this._addCheck({
      kind: "endsWith",
      value,
      ...errorUtil.errToObj(message)
    });
  }
  min(minLength, message) {
    return this._addCheck({
      kind: "min",
      value: minLength,
      ...errorUtil.errToObj(message)
    });
  }
  max(maxLength, message) {
    return this._addCheck({
      kind: "max",
      value: maxLength,
      ...errorUtil.errToObj(message)
    });
  }
  length(len, message) {
    return this._addCheck({
      kind: "length",
      value: len,
      ...errorUtil.errToObj(message)
    });
  }
  /**
   * Equivalent to `.min(1)`
   */
  nonempty(message) {
    return this.min(1, errorUtil.errToObj(message));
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
var ZodNumber = class _ZodNumber extends ZodType {
  constructor() {
    super(...arguments);
    this.min = this.gte;
    this.max = this.lte;
    this.step = this.multipleOf;
  }
  _parse(input2) {
    if (this._def.coerce) {
      input2.data = Number(input2.data);
    }
    const parsedType = this._getType(input2);
    if (parsedType !== ZodParsedType.number) {
      const ctx2 = this._getOrReturnCtx(input2);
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
        if (!util.isInteger(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: "integer",
            received: "float",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "min") {
        const tooSmall = check.inclusive ? input2.data < check.value : input2.data <= check.value;
        if (tooSmall) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
        const tooBig = check.inclusive ? input2.data > check.value : input2.data >= check.value;
        if (tooBig) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
        if (floatSafeRemainder(input2.data, check.value) !== 0) {
          ctx = this._getOrReturnCtx(input2, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_multiple_of,
            multipleOf: check.value,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "finite") {
        if (!Number.isFinite(input2.data)) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
    return { status: status.value, value: input2.data };
  }
  gte(value, message) {
    return this.setLimit("min", value, true, errorUtil.toString(message));
  }
  gt(value, message) {
    return this.setLimit("min", value, false, errorUtil.toString(message));
  }
  lte(value, message) {
    return this.setLimit("max", value, true, errorUtil.toString(message));
  }
  lt(value, message) {
    return this.setLimit("max", value, false, errorUtil.toString(message));
  }
  setLimit(kind, value, inclusive, message) {
    return new _ZodNumber({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil.toString(message)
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
  int(message) {
    return this._addCheck({
      kind: "int",
      message: errorUtil.toString(message)
    });
  }
  positive(message) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  negative(message) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  nonpositive(message) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  nonnegative(message) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  multipleOf(value, message) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil.toString(message)
    });
  }
  finite(message) {
    return this._addCheck({
      kind: "finite",
      message: errorUtil.toString(message)
    });
  }
  safe(message) {
    return this._addCheck({
      kind: "min",
      inclusive: true,
      value: Number.MIN_SAFE_INTEGER,
      message: errorUtil.toString(message)
    })._addCheck({
      kind: "max",
      inclusive: true,
      value: Number.MAX_SAFE_INTEGER,
      message: errorUtil.toString(message)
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
  constructor() {
    super(...arguments);
    this.min = this.gte;
    this.max = this.lte;
  }
  _parse(input2) {
    if (this._def.coerce) {
      try {
        input2.data = BigInt(input2.data);
      } catch {
        return this._getInvalidInput(input2);
      }
    }
    const parsedType = this._getType(input2);
    if (parsedType !== ZodParsedType.bigint) {
      return this._getInvalidInput(input2);
    }
    let ctx = void 0;
    const status = new ParseStatus();
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        const tooSmall = check.inclusive ? input2.data < check.value : input2.data <= check.value;
        if (tooSmall) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
        const tooBig = check.inclusive ? input2.data > check.value : input2.data >= check.value;
        if (tooBig) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
        if (input2.data % check.value !== BigInt(0)) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
    return { status: status.value, value: input2.data };
  }
  _getInvalidInput(input2) {
    const ctx = this._getOrReturnCtx(input2);
    addIssueToContext(ctx, {
      code: ZodIssueCode.invalid_type,
      expected: ZodParsedType.bigint,
      received: ctx.parsedType
    });
    return INVALID;
  }
  gte(value, message) {
    return this.setLimit("min", value, true, errorUtil.toString(message));
  }
  gt(value, message) {
    return this.setLimit("min", value, false, errorUtil.toString(message));
  }
  lte(value, message) {
    return this.setLimit("max", value, true, errorUtil.toString(message));
  }
  lt(value, message) {
    return this.setLimit("max", value, false, errorUtil.toString(message));
  }
  setLimit(kind, value, inclusive, message) {
    return new _ZodBigInt({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil.toString(message)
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
  positive(message) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  negative(message) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  nonpositive(message) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  nonnegative(message) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  multipleOf(value, message) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil.toString(message)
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
  _parse(input2) {
    if (this._def.coerce) {
      input2.data = Boolean(input2.data);
    }
    const parsedType = this._getType(input2);
    if (parsedType !== ZodParsedType.boolean) {
      const ctx = this._getOrReturnCtx(input2);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.boolean,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input2.data);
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
  _parse(input2) {
    if (this._def.coerce) {
      input2.data = new Date(input2.data);
    }
    const parsedType = this._getType(input2);
    if (parsedType !== ZodParsedType.date) {
      const ctx2 = this._getOrReturnCtx(input2);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.date,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    if (Number.isNaN(input2.data.getTime())) {
      const ctx2 = this._getOrReturnCtx(input2);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_date
      });
      return INVALID;
    }
    const status = new ParseStatus();
    let ctx = void 0;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        if (input2.data.getTime() < check.value) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
        if (input2.data.getTime() > check.value) {
          ctx = this._getOrReturnCtx(input2, ctx);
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
      value: new Date(input2.data.getTime())
    };
  }
  _addCheck(check) {
    return new _ZodDate({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  min(minDate, message) {
    return this._addCheck({
      kind: "min",
      value: minDate.getTime(),
      message: errorUtil.toString(message)
    });
  }
  max(maxDate, message) {
    return this._addCheck({
      kind: "max",
      value: maxDate.getTime(),
      message: errorUtil.toString(message)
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
  _parse(input2) {
    const parsedType = this._getType(input2);
    if (parsedType !== ZodParsedType.symbol) {
      const ctx = this._getOrReturnCtx(input2);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.symbol,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input2.data);
  }
};
ZodSymbol.create = (params) => {
  return new ZodSymbol({
    typeName: ZodFirstPartyTypeKind.ZodSymbol,
    ...processCreateParams(params)
  });
};
var ZodUndefined = class extends ZodType {
  _parse(input2) {
    const parsedType = this._getType(input2);
    if (parsedType !== ZodParsedType.undefined) {
      const ctx = this._getOrReturnCtx(input2);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.undefined,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input2.data);
  }
};
ZodUndefined.create = (params) => {
  return new ZodUndefined({
    typeName: ZodFirstPartyTypeKind.ZodUndefined,
    ...processCreateParams(params)
  });
};
var ZodNull = class extends ZodType {
  _parse(input2) {
    const parsedType = this._getType(input2);
    if (parsedType !== ZodParsedType.null) {
      const ctx = this._getOrReturnCtx(input2);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.null,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input2.data);
  }
};
ZodNull.create = (params) => {
  return new ZodNull({
    typeName: ZodFirstPartyTypeKind.ZodNull,
    ...processCreateParams(params)
  });
};
var ZodAny = class extends ZodType {
  constructor() {
    super(...arguments);
    this._any = true;
  }
  _parse(input2) {
    return OK(input2.data);
  }
};
ZodAny.create = (params) => {
  return new ZodAny({
    typeName: ZodFirstPartyTypeKind.ZodAny,
    ...processCreateParams(params)
  });
};
var ZodUnknown = class extends ZodType {
  constructor() {
    super(...arguments);
    this._unknown = true;
  }
  _parse(input2) {
    return OK(input2.data);
  }
};
ZodUnknown.create = (params) => {
  return new ZodUnknown({
    typeName: ZodFirstPartyTypeKind.ZodUnknown,
    ...processCreateParams(params)
  });
};
var ZodNever = class extends ZodType {
  _parse(input2) {
    const ctx = this._getOrReturnCtx(input2);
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
  _parse(input2) {
    const parsedType = this._getType(input2);
    if (parsedType !== ZodParsedType.undefined) {
      const ctx = this._getOrReturnCtx(input2);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.void,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input2.data);
  }
};
ZodVoid.create = (params) => {
  return new ZodVoid({
    typeName: ZodFirstPartyTypeKind.ZodVoid,
    ...processCreateParams(params)
  });
};
var ZodArray = class _ZodArray extends ZodType {
  _parse(input2) {
    const { ctx, status } = this._processInputParams(input2);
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
  min(minLength, message) {
    return new _ZodArray({
      ...this._def,
      minLength: { value: minLength, message: errorUtil.toString(message) }
    });
  }
  max(maxLength, message) {
    return new _ZodArray({
      ...this._def,
      maxLength: { value: maxLength, message: errorUtil.toString(message) }
    });
  }
  length(len, message) {
    return new _ZodArray({
      ...this._def,
      exactLength: { value: len, message: errorUtil.toString(message) }
    });
  }
  nonempty(message) {
    return this.min(1, message);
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
      shape: () => newShape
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
var ZodObject = class _ZodObject extends ZodType {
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
  _parse(input2) {
    const parsedType = this._getType(input2);
    if (parsedType !== ZodParsedType.object) {
      const ctx2 = this._getOrReturnCtx(input2);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    const { status, ctx } = this._processInputParams(input2);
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
  strict(message) {
    errorUtil.errToObj;
    return new _ZodObject({
      ...this._def,
      unknownKeys: "strict",
      ...message !== void 0 ? {
        errorMap: (issue, ctx) => {
          const defaultError = this._def.errorMap?.(issue, ctx).message ?? ctx.defaultError;
          if (issue.code === "unrecognized_keys")
            return {
              message: errorUtil.errToObj(message).message ?? defaultError
            };
          return {
            message: defaultError
          };
        }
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
      shape: () => ({
        ...this._def.shape(),
        ...augmentation
      })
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
      shape: () => ({
        ...this._def.shape(),
        ...merging._def.shape()
      }),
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
      shape: () => shape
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
      shape: () => shape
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
      shape: () => newShape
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
      shape: () => newShape
    });
  }
  keyof() {
    return createZodEnum(util.objectKeys(this.shape));
  }
};
ZodObject.create = (shape, params) => {
  return new ZodObject({
    shape: () => shape,
    unknownKeys: "strip",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
ZodObject.strictCreate = (shape, params) => {
  return new ZodObject({
    shape: () => shape,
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
  _parse(input2) {
    const { ctx } = this._processInputParams(input2);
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
ZodUnion.create = (types, params) => {
  return new ZodUnion({
    options: types,
    typeName: ZodFirstPartyTypeKind.ZodUnion,
    ...processCreateParams(params)
  });
};
var getDiscriminator = (type) => {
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
};
var ZodDiscriminatedUnion = class _ZodDiscriminatedUnion extends ZodType {
  _parse(input2) {
    const { ctx } = this._processInputParams(input2);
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
function mergeValues(a, b) {
  const aType = getParsedType(a);
  const bType = getParsedType(b);
  if (a === b) {
    return { valid: true, data: a };
  } else if (aType === ZodParsedType.object && bType === ZodParsedType.object) {
    const bKeys = util.objectKeys(b);
    const sharedKeys = util.objectKeys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    for (const key of sharedKeys) {
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  } else if (aType === ZodParsedType.array && bType === ZodParsedType.array) {
    if (a.length !== b.length) {
      return { valid: false };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  } else if (aType === ZodParsedType.date && bType === ZodParsedType.date && +a === +b) {
    return { valid: true, data: a };
  } else {
    return { valid: false };
  }
}
var ZodIntersection = class extends ZodType {
  _parse(input2) {
    const { status, ctx } = this._processInputParams(input2);
    const handleParsed = (parsedLeft, parsedRight) => {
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
    };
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
  _parse(input2) {
    const { status, ctx } = this._processInputParams(input2);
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
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input2) {
    const { status, ctx } = this._processInputParams(input2);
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
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input2) {
    const { status, ctx } = this._processInputParams(input2);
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
  _parse(input2) {
    const { status, ctx } = this._processInputParams(input2);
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
    const elements = [...ctx.data.values()].map((item, i) => valueType._parse(new ParseInputLazyPath(ctx, item, ctx.path, i)));
    if (ctx.common.async) {
      return Promise.all(elements).then((elements2) => finalizeSet(elements2));
    } else {
      return finalizeSet(elements);
    }
  }
  min(minSize, message) {
    return new _ZodSet({
      ...this._def,
      minSize: { value: minSize, message: errorUtil.toString(message) }
    });
  }
  max(maxSize, message) {
    return new _ZodSet({
      ...this._def,
      maxSize: { value: maxSize, message: errorUtil.toString(message) }
    });
  }
  size(size, message) {
    return this.min(size, message).max(size, message);
  }
  nonempty(message) {
    return this.min(1, message);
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
  constructor() {
    super(...arguments);
    this.validate = this.implement;
  }
  _parse(input2) {
    const { ctx } = this._processInputParams(input2);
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
  get schema() {
    return this._def.getter();
  }
  _parse(input2) {
    const { ctx } = this._processInputParams(input2);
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
  _parse(input2) {
    if (input2.data !== this._def.value) {
      const ctx = this._getOrReturnCtx(input2);
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_literal,
        expected: this._def.value
      });
      return INVALID;
    }
    return { status: "valid", value: input2.data };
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
function createZodEnum(values, params) {
  return new ZodEnum({
    values,
    typeName: ZodFirstPartyTypeKind.ZodEnum,
    ...processCreateParams(params)
  });
}
var ZodEnum = class _ZodEnum extends ZodType {
  _parse(input2) {
    if (typeof input2.data !== "string") {
      const ctx = this._getOrReturnCtx(input2);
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
    if (!this._cache.has(input2.data)) {
      const ctx = this._getOrReturnCtx(input2);
      const expectedValues = this._def.values;
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_enum_value,
        options: expectedValues
      });
      return INVALID;
    }
    return OK(input2.data);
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
  extract(values, newDef = this._def) {
    return _ZodEnum.create(values, {
      ...this._def,
      ...newDef
    });
  }
  exclude(values, newDef = this._def) {
    return _ZodEnum.create(this.options.filter((opt) => !values.includes(opt)), {
      ...this._def,
      ...newDef
    });
  }
};
ZodEnum.create = createZodEnum;
var ZodNativeEnum = class extends ZodType {
  _parse(input2) {
    const nativeEnumValues = util.getValidEnumValues(this._def.values);
    const ctx = this._getOrReturnCtx(input2);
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
    if (!this._cache.has(input2.data)) {
      const expectedValues = util.objectValues(nativeEnumValues);
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_enum_value,
        options: expectedValues
      });
      return INVALID;
    }
    return OK(input2.data);
  }
  get enum() {
    return this._def.values;
  }
};
ZodNativeEnum.create = (values, params) => {
  return new ZodNativeEnum({
    values,
    typeName: ZodFirstPartyTypeKind.ZodNativeEnum,
    ...processCreateParams(params)
  });
};
var ZodPromise = class extends ZodType {
  unwrap() {
    return this._def.type;
  }
  _parse(input2) {
    const { ctx } = this._processInputParams(input2);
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
  innerType() {
    return this._def.schema;
  }
  sourceType() {
    return this._def.schema._def.typeName === ZodFirstPartyTypeKind.ZodEffects ? this._def.schema.sourceType() : this._def.schema;
  }
  _parse(input2) {
    const { status, ctx } = this._processInputParams(input2);
    const effect = this._def.effect || null;
    const checkCtx = {
      addIssue: (arg) => {
        addIssueToContext(ctx, arg);
        if (arg.fatal) {
          status.abort();
        } else {
          status.dirty();
        }
      },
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
      const executeRefinement = (acc) => {
        const result = effect.refinement(acc, checkCtx);
        if (ctx.common.async) {
          return Promise.resolve(result);
        }
        if (result instanceof Promise) {
          throw new Error("Async refinement encountered during synchronous parse operation. Use .parseAsync instead.");
        }
        return acc;
      };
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
  _parse(input2) {
    const parsedType = this._getType(input2);
    if (parsedType === ZodParsedType.undefined) {
      return OK(void 0);
    }
    return this._def.innerType._parse(input2);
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
  _parse(input2) {
    const parsedType = this._getType(input2);
    if (parsedType === ZodParsedType.null) {
      return OK(null);
    }
    return this._def.innerType._parse(input2);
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
  _parse(input2) {
    const { ctx } = this._processInputParams(input2);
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
  _parse(input2) {
    const { ctx } = this._processInputParams(input2);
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
  _parse(input2) {
    const parsedType = this._getType(input2);
    if (parsedType !== ZodParsedType.nan) {
      const ctx = this._getOrReturnCtx(input2);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.nan,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return { status: "valid", value: input2.data };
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
  _parse(input2) {
    const { ctx } = this._processInputParams(input2);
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
  _parse(input2) {
    const { status, ctx } = this._processInputParams(input2);
    if (ctx.common.async) {
      const handleAsync = async () => {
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
      };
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
  static create(a, b) {
    return new _ZodPipeline({
      in: a,
      out: b,
      typeName: ZodFirstPartyTypeKind.ZodPipeline
    });
  }
};
var ZodReadonly = class extends ZodType {
  _parse(input2) {
    const result = this._def.innerType._parse(input2);
    const freeze = (data) => {
      if (isValid(data)) {
        data.value = Object.freeze(data.value);
      }
      return data;
    };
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
var instanceOfType = (cls, params = {
  message: `Input not instance of ${cls.name}`
}) => custom((data) => data instanceof cls, params);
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
var ostring = () => stringType().optional();
var onumber = () => numberType().optional();
var oboolean = () => booleanType().optional();
var coerce = {
  string: ((arg) => ZodString.create({ ...arg, coerce: true })),
  number: ((arg) => ZodNumber.create({ ...arg, coerce: true })),
  boolean: ((arg) => ZodBoolean.create({
    ...arg,
    coerce: true
  })),
  bigint: ((arg) => ZodBigInt.create({ ...arg, coerce: true })),
  date: ((arg) => ZodDate.create({ ...arg, coerce: true }))
};
var NEVER = INVALID;

// packages/contracts/src/billing-credits.ts
var BillingOwnerType = external_exports.enum(["user", "team"]);
var BillingProvider = external_exports.enum(["wechat", "stripe"]);
var BillingEnabledProvider = BillingProvider;
var MoneyFen = external_exports.number().int().nonnegative();
var CreditsAmount = external_exports.number().int().positive();
var CreditBalance = external_exports.number().finite().min(-2147483647).max(2147483647).multipleOf(0.01);
var ConfiguredCreditQuantity = CreditBalance.refine((value) => Number.isInteger(value) && value > 0, "positive integer credits required");
var CreditLedgerAmount = CreditBalance.refine((value) => value > 0, "credit amount must be positive");
var OrderNo = external_exports.string().regex(/^b[gm]\d{14}[A-Za-z0-9]{6}$/);
var IsoDateTime = external_exports.string().min(1);
var BillingOrderStatus = external_exports.enum(["PENDING", "PROCESSING", "SUCCESS", "FAILED", "CLOSED"]);
var BillingTransactionType = external_exports.enum(["purchase", "bonus", "grant", "consume", "subscription_grant", "subscription_expire", "welcome_grant", "welcome_expire"]);
var BillingTransactionDirection = external_exports.union([external_exports.literal(1), external_exports.literal(-1)]);
var BillingTransactionSourceType = external_exports.enum(["payment_order", "admin_grant", "model_request", "subscription_period", "welcome_period"]);
var CreditPeriodKind = external_exports.enum(["subscription", "welcome"]);
var BillingErrorCode = external_exports.enum([
  "payment_provider_not_configured",
  // E1：渠道未配置（入口不可用；不展示永远失败的二维码）
  "package_not_found",
  // E8：套餐不存在
  "package_disabled",
  // E8：套餐已下架/禁用
  "org_billing_disabled",
  // I-12：组织计费开关关闭时不得新建订单
  "order_not_found",
  "order_not_cancelable",
  // R5：订单不存在或调用者无归属权限（不泄露存在性）
  "forbidden",
  // 通用越权（组织主体非 owner/admin、非平台管理员等）
  "wechat_upstream_failed",
  // E2：微信 Native 下单失败（不落库为订单，I-13）
  "order_not_pending",
  // 状态机拒绝：目标订单不在可迁移态（含并发抢占失败）
  "invalid_amount",
  // 发放额度 ≤0 / 非整数，或到账超出钱包整数容量
  "reason_required",
  // 人工发放缺原因
  "owner_not_found",
  // 计费主体不存在
  "signature_invalid",
  // E1：微信回调验签失败（不得入账）
  "amount_mismatch",
  // E2：回调金额与订单快照不一致（I-5）
  "mock_forbidden"
  // E6：生产环境调用 mock 支付端点
]);
var BillingConfig = external_exports.object({
  enabledProviders: external_exports.array(BillingEnabledProvider)
}).strict();
var PackageOwnerScope = external_exports.enum(["user", "team", "both"]);
var CreditPackage = external_exports.object({
  packageId: external_exports.string().min(1),
  ownerType: PackageOwnerScope,
  region: external_exports.string().min(1),
  // 参考实现 cn/global；本仓按部署种子数据
  currency: external_exports.string().min(1),
  // 如 "CNY"
  amountFen: MoneyFen,
  // 服务端唯一计算源；前端不换算
  displayAmount: external_exports.string().min(1),
  // 展示串（如 "¥99.00"），服务端生成
  baseCredits: CreditsAmount,
  bonusCredits: external_exports.number().int().nonnegative(),
  bonusRate: external_exports.number().nonnegative(),
  // 0.2 = 赠送 20%
  totalCredits: CreditsAmount
  // = baseCredits + bonusCredits（配置一致性由种子数据校验保证）
}).strict();
var BillingOrder = external_exports.object({
  orderNo: OrderNo,
  ownerType: BillingOwnerType,
  ownerId: external_exports.string().min(1),
  provider: BillingProvider,
  status: BillingOrderStatus,
  packageId: external_exports.string().min(1),
  amountFen: MoneyFen,
  // 下单时套餐快照，此后不可变（I-5）
  baseCredits: CreditsAmount,
  bonusCredits: external_exports.number().int().nonnegative(),
  currency: external_exports.string().min(1),
  qrCodeUrl: external_exports.string().min(1).nullable(),
  // 终态原支付页未知时为空；待支付必须是真实绑定
  createdAt: IsoDateTime,
  paidAt: IsoDateTime.nullable(),
  // 仅 SUCCESS 后可非空（I-14）
  notifyAt: IsoDateTime.nullable(),
  expiredAt: IsoDateTime.nullable(),
  // 原支付页真实期限；终态未知时不编造
  closedAt: IsoDateTime.nullable(),
  // 仅 CLOSED 后可非空
  lastErrorCode: BillingErrorCode.nullable()
  // 失败留痕（用户可读错误码）
}).strict().superRefine((value, ctx) => {
  if ((value.status === "PENDING" || value.status === "PROCESSING") && (value.qrCodeUrl === null || value.expiredAt === null)) ctx.addIssue({ code: "custom", message: "pending payment requires its original address and expiry" });
});
var CreditWallet = external_exports.object({
  ownerType: BillingOwnerType,
  ownerId: external_exports.string().min(1),
  balance: CreditBalance,
  permanentBalance: CreditBalance.optional(),
  subscriptionCredits: CreditBalance.refine((value) => value >= 0).optional(),
  subscriptionExpiresAt: IsoDateTime.nullable().optional(),
  reservedCredits: external_exports.number().finite().nonnegative().multipleOf(0.01).optional(),
  availableBalance: external_exports.number().finite().multipleOf(0.01).optional(),
  totalPurchased: external_exports.number().int().nonnegative(),
  totalGranted: CreditBalance.refine((value) => value >= 0),
  updatedAt: IsoDateTime
}).strict();
var CreditTransaction = external_exports.object({
  txnId: external_exports.string().min(1),
  type: BillingTransactionType,
  direction: BillingTransactionDirection,
  credits: CreditLedgerAmount,
  balanceAfter: CreditBalance,
  // 账实相符锚点（I-3）
  sourceType: BillingTransactionSourceType,
  sourceId: external_exports.string().min(1),
  // 订单号 / 发放记录号
  operatorId: external_exports.string().min(1).nullable(),
  // 人工发放必填（I-8：操作者可查）；其余为 null
  reason: external_exports.string().nullable(),
  // 人工发放必填（I-8），其余可空
  createdAt: IsoDateTime
}).strict();
var OrgBillingSetting = external_exports.object({
  orgId: external_exports.string().min(1),
  creditEnabled: external_exports.boolean(),
  // 只影响新建订单（I-12）
  updatedAt: IsoDateTime
}).strict();
var WechatNotifyAck = external_exports.object({
  code: external_exports.enum(["SUCCESS", "FAIL"])
}).strict();
var operations = {
  /** UC-BC-1：渠道配置读模型（未启用=[]，不是 503）。 */
  getBillingConfig: {
    method: "GET",
    path: "/billing/config",
    in: external_exports.object({}).strict(),
    out: BillingConfig,
    err: []
  },
  /** UC-BC-2：套餐列表（只含 enabled 且匹配 ownerType 的套餐；空列表合法）。 */
  listPackages: {
    method: "GET",
    path: "/billing/packages",
    in: external_exports.object({ ownerType: BillingOwnerType }).strict(),
    out: external_exports.object({ items: external_exports.array(CreditPackage) }).strict(),
    err: ["forbidden"]
  },
  /** UC-BC-3：创建充值订单（无金额入参——金额/额度一律取服务端套餐快照）。 */
  createPaymentOrder: {
    method: "POST",
    path: "/billing/orders",
    in: external_exports.object({
      ownerType: BillingOwnerType,
      ownerId: external_exports.string().min(1).optional(),
      // user 主体缺省=本人；team 主体必填
      packageId: external_exports.string().min(1),
      provider: BillingProvider
    }).strict().refine((value) => value.ownerType !== "team" || value.ownerId !== void 0, {
      message: "ownerId is required for a team order",
      path: ["ownerId"]
    }),
    out: external_exports.object({ order: BillingOrder }).strict(),
    err: [
      "payment_provider_not_configured",
      "forbidden",
      "org_billing_disabled",
      "package_not_found",
      "package_disabled",
      "wechat_upstream_failed"
    ]
  },
  /** UC-BC-4：订单状态查询（前端 3s 轮询用；纯读，不驱动状态变化）。 */
  getPaymentOrder: {
    method: "GET",
    path: "/billing/orders/:orderNo",
    in: external_exports.object({ orderNo: OrderNo }).strict(),
    out: external_exports.object({ order: BillingOrder }).strict(),
    err: ["order_not_found"]
  },
  /** Cancel an owned unpaid order only after merchant closure is confirmed. */
  cancelPaymentOrder: {
    method: "POST",
    path: "/billing/orders/:orderNo/cancel",
    in: external_exports.object({ orderNo: OrderNo }).strict(),
    out: external_exports.object({ order: BillingOrder }).strict(),
    err: ["order_not_found", "order_not_cancelable", "payment_provider_not_configured", "wechat_upstream_failed"]
  },
  /** UC-BC-5：钱包（无记录返回全零空钱包，不 404）。 */
  getWallet: {
    method: "GET",
    path: "/billing/wallet",
    in: external_exports.object({
      ownerType: BillingOwnerType,
      ownerId: external_exports.string().min(1).optional()
    }).strict(),
    out: external_exports.object({ wallet: CreditWallet }).strict(),
    err: ["forbidden"]
  },
  /** UC-BC-6：流水（游标分页；空列表合法）。 */
  listTransactions: {
    method: "GET",
    path: "/billing/transactions",
    in: external_exports.object({
      ownerType: BillingOwnerType,
      ownerId: external_exports.string().min(1).optional(),
      type: BillingTransactionType.optional(),
      limit: external_exports.number().int().positive().max(100).optional(),
      cursor: external_exports.string().optional()
    }).strict(),
    out: external_exports.object({
      items: external_exports.array(CreditTransaction),
      nextCursor: external_exports.string().nullable()
    }).strict(),
    err: ["forbidden"]
  },
  /**
   * UC-BC-7：微信支付回调（**raw body**，不进通用 JSON 解析管道——参考 main.ts 的 raw 先例）。
   * `in` 只为 shape 声明：原始报文 + 验签头；拒绝路径同样以 `out.code = FAIL` 表达（不额外抛 HTTP 错误码）。
   */
  wechatNotify: {
    method: "POST",
    path: "/billing/webhooks/wechat",
    in: external_exports.object({
      rawBody: external_exports.string(),
      headers: external_exports.record(external_exports.string(), external_exports.string())
    }).strict(),
    out: WechatNotifyAck,
    err: []
  },
  /** UC-BC-8：mock 完成订单（生产环境恒 mock_forbidden；走与回调相同的抢占+入账内核）。 */
  mockCompletePaymentOrder: {
    method: "POST",
    path: "/billing/orders/:orderNo/mock-paid",
    in: external_exports.object({ orderNo: OrderNo }).strict(),
    out: external_exports.object({ order: BillingOrder }).strict(),
    err: ["mock_forbidden", "order_not_found", "order_not_pending"]
  },
  /** UC-BC-9：管理端查钱包（不存在返回 owner_not_found，不返回空壳）。 */
  adminGetWallet: {
    method: "GET",
    path: "/billing/admin/wallets/:ownerType/:ownerId",
    in: external_exports.object({
      ownerType: BillingOwnerType,
      ownerId: external_exports.string().min(1)
    }).strict(),
    out: external_exports.object({ wallet: CreditWallet }).strict(),
    err: ["forbidden", "owner_not_found"]
  },
  /** UC-BC-10：管理端发放额度（原因必填；同事务写钱包+grant 流水，I-8）。 */
  adminGrantCredits: {
    method: "POST",
    path: "/billing/admin/credits/grant",
    in: external_exports.object({
      ownerType: BillingOwnerType,
      ownerId: external_exports.string().min(1),
      credits: CreditsAmount,
      reason: external_exports.string().min(1)
    }).strict(),
    out: external_exports.object({ transaction: CreditTransaction, wallet: CreditWallet }).strict(),
    err: ["forbidden", "owner_not_found", "invalid_amount", "reason_required"]
  },
  /** UC-BC-11：读组织计费设置（owner/admin 或平台管理员）。 */
  getOrgBillingSetting: {
    method: "GET",
    path: "/billing/org-settings/:orgId",
    in: external_exports.object({ orgId: external_exports.string().min(1) }).strict(),
    out: external_exports.object({ setting: OrgBillingSetting }).strict(),
    err: ["forbidden", "owner_not_found"]
  },
  /** UC-BC-12：改组织计费设置（只影响后续 createPaymentOrder，I-12）。 */
  updateOrgBillingSetting: {
    method: "PATCH",
    path: "/billing/org-settings/:orgId",
    in: external_exports.object({ orgId: external_exports.string().min(1), creditEnabled: external_exports.boolean() }).strict(),
    out: external_exports.object({ setting: OrgBillingSetting }).strict(),
    err: ["forbidden", "owner_not_found"]
  }
};

// packages/contracts/src/billing-subscription.ts
var SubscriptionCreditGrant = external_exports.object({
  status: external_exports.enum(["none", "pending", "granted", "expired"]),
  grant: external_exports.object({
    credits: ConfiguredCreditQuantity,
    remainingCredits: CreditBalance.refine((value) => value >= 0),
    periodStart: external_exports.string().datetime({ offset: true }),
    periodEnd: external_exports.string().datetime({ offset: true })
  }).strict().nullable()
}).strict().superRefine((value, context) => {
  if ((value.status === "granted" || value.status === "expired") !== Boolean(value.grant)) context.addIssue({ code: "custom", message: "grant state and period must agree" });
  if (value.grant && value.grant.remainingCredits > value.grant.credits) context.addIssue({ code: "custom", message: "remaining credits exceed their frozen grant" });
  if (value.grant && (Date.parse(value.grant.periodEnd) <= Date.parse(value.grant.periodStart) || value.status === "expired" && value.grant.remainingCredits !== 0)) context.addIssue({ code: "custom", message: "invalid grant period" });
});
var SubscriptionStatus = external_exports.enum([
  "none",
  "active",
  "trialing",
  "past_due",
  "canceled",
  "incomplete",
  "unpaid",
  "paused",
  "incomplete_expired"
]);
var SubscriptionErrorCode = external_exports.enum([
  "payment_provider_not_configured",
  // I-6：Stripe 未启用/配置缺失（不阻塞启动；接口返回此码或入口不可见）
  "already_subscribed",
  // I-5：已订阅用户请求升级链接（前端应改用管理入口）
  "not_subscribed",
  // I-5：未订阅用户请求管理链接（前端应改用升级入口）
  "forbidden",
  // 通用越权
  "signature_invalid"
  // I-7：webhook 验签失败（不写任何状态）
]);
var SubscriptionInfo = external_exports.object({
  status: SubscriptionStatus,
  planRef: external_exports.string().min(1).nullable(),
  // Stripe 侧价格/产品标识；展示名映射属 UI 层（usecases Q1）
  currentPeriodEnd: external_exports.string().min(1).nullable(),
  // ISO 8601
  cancelAtPeriodEnd: external_exports.boolean().default(false),
  creditGrant: SubscriptionCreditGrant.optional(),
  paymentProvider: external_exports.enum(["wechat", "stripe"]).optional(),
  purchaseMode: external_exports.literal("manual_monthly").optional(),
  checkoutPending: external_exports.boolean().optional(),
  paymentReviewRequired: external_exports.boolean().optional()
}).strict();
var SubscriptionHistoryItem = external_exports.object({
  id: external_exports.string().min(1),
  item: external_exports.enum(["Pro \u6708\u5EA6\u8BA2\u9605", "Pro \u8BA2\u9605"]),
  periodStart: external_exports.string().datetime({ offset: true }).nullable(),
  periodEnd: external_exports.string().datetime({ offset: true }).nullable(),
  amountMinor: external_exports.number().int().nonnegative().safe().nullable(),
  currency: external_exports.string().regex(/^[A-Z]{3}$/).nullable()
}).strict().refine((v) => v.amountMinor === null === (v.currency === null), "amount and currency must agree");
var SubscriptionHistory = external_exports.object({ items: external_exports.array(SubscriptionHistoryItem).max(100), hasMore: external_exports.boolean() }).strict();
var SubscriptionHistoryQuery = external_exports.object({ limit: external_exports.coerce.number().int().min(1).max(100).default(5), offset: external_exports.coerce.number().int().min(0).max(1e4).default(0) }).strict();
var SubscriptionLink = external_exports.object({
  url: external_exports.string().url()
}).strict();
var StripeWebhookAck = external_exports.object({
  received: external_exports.literal(true)
}).strict();
var operations2 = {
  getSubscriptionHistory: {
    method: "GET",
    path: "/billing/subscription/history",
    in: SubscriptionHistoryQuery,
    out: SubscriptionHistory,
    err: []
  },
  /** UC-BS-1：读取订阅状态（纯读；webhook 未到时返回当前已存状态，绝不把已订阅报成 none）。 */
  getSubscriptionInfo: {
    method: "GET",
    path: "/billing/subscription",
    in: external_exports.object({}).strict(),
    out: SubscriptionInfo,
    err: []
  },
  /** UC-BS-2：取升级链接（仅未订阅；含用户引用与语言预填）。 */
  getUpgradeLink: {
    method: "POST",
    path: "/billing/subscription/upgrade-link",
    in: external_exports.object({ provider: external_exports.enum(["wechat", "stripe"]).optional() }).strict(),
    out: SubscriptionLink,
    err: ["payment_provider_not_configured", "already_subscribed"]
  },
  /** UC-BS-3：取管理链接（仅已订阅；Billing 门户）。 */
  getManagementLink: {
    method: "GET",
    path: "/billing/subscription/management-link",
    in: external_exports.object({}).strict(),
    out: SubscriptionLink,
    err: ["payment_provider_not_configured", "not_subscribed"]
  },
  /**
   * UC-BS-4：Stripe webhook（**raw body**，不进通用 JSON 解析管道）。
   * 唯一写者路径（I-1）；验签失败 400 且不写任何状态（I-7）；未知事件 200 + ignored 审计。
   */
  stripeWebhook: {
    method: "POST",
    path: "/billing/webhooks/stripe",
    in: external_exports.object({
      rawBody: external_exports.string(),
      headers: external_exports.record(external_exports.string(), external_exports.string())
    }).strict(),
    out: StripeWebhookAck,
    err: []
  }
};

// packages/contracts/src/billing-pricing.ts
var PricingMarket = external_exports.enum(["cn", "us"]);
var PricingCurrency = external_exports.enum(["CNY", "USD"]);
var BillingCycle = external_exports.enum(["month", "year"]);
var RenewalMode = external_exports.enum(["manual", "automatic"]);
var Identifier = external_exports.string().min(1).max(128);
var Timestamp = external_exports.string().datetime({ offset: true });
var AmountMinor = external_exports.number().int().positive().safe();
var ProductBase = external_exports.object({ sku: Identifier, currency: PricingCurrency, amountMinor: AmountMinor }).strict();
var PricingProduct = external_exports.discriminatedUnion("kind", [
  ProductBase.extend({ kind: external_exports.literal("subscription"), cycle: BillingCycle, monthlyCredits: ConfiguredCreditQuantity }),
  ProductBase.extend({ kind: external_exports.literal("credit_topup"), credits: ConfiguredCreditQuantity })
]);
var PricingCatalogBase = external_exports.object({
  version: Identifier,
  market: PricingMarket,
  enabledProviders: external_exports.array(BillingProvider).max(2),
  products: external_exports.array(PricingProduct).max(20)
}).strict();
function validatePricingCatalog(value, ctx) {
  const expected = value.market === "cn" ? "CNY" : "USD";
  if (value.products.some((product) => product.currency !== expected)) ctx.addIssue({ code: "custom", message: "market and currency must agree" });
  if (new Set(value.products.map((product) => product.sku)).size !== value.products.length) ctx.addIssue({ code: "custom", message: "duplicate product SKU" });
  if (new Set(value.enabledProviders).size !== value.enabledProviders.length) ctx.addIssue({ code: "custom", message: "duplicate payment provider" });
}
var WelcomeCreditPolicy = external_exports.object({
  credits: ConfiguredCreditQuantity,
  validityDays: external_exports.number().int().min(1).max(3650)
}).strict();
var PricingCatalog = PricingCatalogBase.extend({ welcomeCreditPolicy: WelcomeCreditPolicy.optional() }).superRefine(validatePricingCatalog);
var PersonalCheckoutRequest = external_exports.object({
  sku: Identifier,
  catalogVersion: Identifier,
  provider: BillingProvider,
  idempotencyKey: external_exports.string().min(16).max(128)
}).strict();
var PersonalCheckoutResult = external_exports.object({
  purchaseRef: Identifier,
  url: external_exports.string().url().nullable(),
  expiresAt: Timestamp.nullable(),
  provider: BillingProvider,
  renewalMode: RenewalMode
}).strict().superRefine((value, ctx) => {
  if (value.provider === "wechat" && value.renewalMode !== "manual") ctx.addIssue({ code: "custom", message: "WeChat purchases renew manually" });
  if (value.url === null !== (value.expiresAt === null)) ctx.addIssue({ code: "custom", message: "checkout address and expiry must both be known or both be null" });
});
var WelcomeGrant = external_exports.object({
  credits: ConfiguredCreditQuantity,
  remainingCredits: external_exports.number().finite().min(0).multipleOf(0.01),
  grantedAt: Timestamp,
  expiresAt: Timestamp
}).strict();
var WelcomeCreditGrant = external_exports.object({
  status: external_exports.enum(["none", "granted", "expired"]),
  grant: WelcomeGrant.nullable()
}).strict().superRefine((value, ctx) => {
  if (value.status === "none" !== (value.grant === null)) ctx.addIssue({ code: "custom", message: "welcome state and grant must agree" });
  if (value.grant && (Date.parse(value.grant.expiresAt) <= Date.parse(value.grant.grantedAt) || value.grant.remainingCredits > value.grant.credits)) {
    ctx.addIssue({ code: "custom", message: "welcome grant snapshot is invalid" });
  }
  if (value.status === "expired" && value.grant?.remainingCredits !== 0) ctx.addIssue({ code: "custom", message: "expired welcome credits must be zero" });
});
var PricingSubscriptionInfo = SubscriptionInfo.omit({ purchaseMode: true }).extend({
  currentPeriodEnd: Timestamp.nullable(),
  plan: external_exports.literal("pro").nullable(),
  billingCycle: BillingCycle.nullable(),
  renewalMode: RenewalMode.nullable(),
  welcomeCreditGrant: WelcomeCreditGrant
}).superRefine((value, ctx) => {
  if (value.plan === "pro" && (!value.billingCycle || !value.renewalMode || !value.paymentProvider || !value.currentPeriodEnd)) ctx.addIssue({ code: "custom", message: "Pro payment facts are required" });
  if (value.plan === null && (value.billingCycle !== null || value.renewalMode !== null)) ctx.addIssue({ code: "custom", message: "no plan has no billing cycle" });
  if (value.paymentProvider === "wechat" && value.renewalMode === "automatic") ctx.addIssue({ code: "custom", message: "WeChat purchases renew manually" });
  if (value.plan === "pro" && value.paymentProvider === "stripe" && value.renewalMode !== "automatic") ctx.addIssue({ code: "custom", message: "Stripe subscriptions renew automatically" });
  if (value.creditGrant?.grant && value.currentPeriodEnd && Date.parse(value.creditGrant.grant.periodEnd) > Date.parse(value.currentPeriodEnd)) ctx.addIssue({ code: "custom", message: "credit period cannot exceed paid entitlement" });
  if (value.creditGrant?.grant) {
    const days = (Date.parse(value.creditGrant.grant.periodEnd) - Date.parse(value.creditGrant.grant.periodStart)) / 864e5;
    if (days < 28 || days > 31) ctx.addIssue({ code: "custom", message: "Pro credits use one monthly period, not the payment year" });
  }
});
var operations3 = {
  getPricingCatalog: { method: "GET", path: "/billing/catalog", in: external_exports.object({}).strict(), out: PricingCatalog, err: [] },
  getPricingEntitlement: { method: "GET", path: "/billing/subscription/entitlement", in: external_exports.object({}).strict(), out: PricingSubscriptionInfo, err: [] },
  createPersonalCheckout: {
    method: "POST",
    path: "/billing/checkout",
    in: PersonalCheckoutRequest,
    out: PersonalCheckoutResult,
    err: ["payment_provider_not_configured", "already_subscribed", "catalog_changed", "product_unavailable", "idempotency_conflict"]
  }
};
var CatalogInteger = external_exports.number().int().positive().max(2147483647);
var CatalogTeamTerms = external_exports.object({
  includedSeats: CatalogInteger,
  additionalSeatAmountMinor: CatalogInteger,
  additionalSeatMonthlyCredits: ConfiguredCreditQuantity
}).strict();
var AdminCatalogProductValues = external_exports.object({
  amountMinor: CatalogInteger,
  baseCredits: ConfiguredCreditQuantity,
  bonusCredits: external_exports.number().int().min(0).max(2147483647),
  enabled: external_exports.boolean(),
  teamTerms: CatalogTeamTerms.nullable()
}).strict().superRefine((value, ctx) => {
  if (value.baseCredits + value.bonusCredits > 2147483647 || Math.round(value.bonusCredits / value.baseCredits * 1e4) >= 1e6) {
    ctx.addIssue({ code: "custom", message: "credit amounts exceed the supported range" });
  }
});
var AdminCatalogProduct = external_exports.object({
  market: PricingMarket,
  sku: Identifier,
  currency: PricingCurrency,
  owner: external_exports.enum(["user", "team", "both"]),
  kind: external_exports.enum(["subscription", "credit_topup"]),
  cycle: BillingCycle.nullable(),
  revision: external_exports.string().regex(/^[a-f0-9]{64}$/),
  values: AdminCatalogProductValues
}).strict();
var adminCatalogOperations = {
  list: {
    path: "/platform/billing/catalog",
    in: external_exports.object({ market: PricingMarket }).strict(),
    out: external_exports.object({ items: external_exports.array(AdminCatalogProduct), writable: external_exports.boolean() }).strict()
  },
  update: {
    path: "/platform/billing/catalog/product",
    in: external_exports.object({
      market: PricingMarket,
      sku: Identifier,
      expectedRevision: AdminCatalogProduct.shape.revision,
      values: AdminCatalogProductValues
    }).strict(),
    out: AdminCatalogProduct
  }
};
var WelcomePolicyEntry = WelcomeCreditPolicy.extend({ market: PricingMarket, revision: external_exports.string().uuid() });
var adminWelcomeCreditOperations = {
  list: {
    path: "/platform/billing/welcome-credits",
    in: external_exports.object({ market: PricingMarket }).strict(),
    out: external_exports.object({ policy: WelcomePolicyEntry, writable: external_exports.boolean() }).strict()
  },
  update: {
    path: "/platform/billing/welcome-credits",
    in: WelcomeCreditPolicy.extend({ market: PricingMarket, expectedRevision: external_exports.string().uuid() }),
    out: WelcomePolicyEntry
  }
};

// packages/contracts/src/billing-consumption.ts
var CREDIT_ADMISSION_POLICY = "enterprise_member_allowance_then_personal_strict";
var CreditRateBps = external_exports.number().int().min(1).max(1e6);
var CreditConsumptionSettings = external_exports.object({ creditPreflightEnabled: external_exports.boolean(), admissionPolicy: external_exports.enum([CREDIT_ADMISSION_POLICY, "personal_nonnegative_enterprise_overdraft"]).optional() }).strict();
var RateMarket = external_exports.enum(["cn", "us"]);
var MarketRateSetting = external_exports.object({ overrideBps: CreditRateBps.nullable(), effectiveBps: CreditRateBps });
var PlatformCreditConsumptionSettings = CreditConsumptionSettings.extend({
  creditRateBps: CreditRateBps.nullable().optional(),
  effectiveCreditRateBps: CreditRateBps.optional(),
  marketRates: external_exports.object({ cn: MarketRateSetting, us: MarketRateSetting }).optional()
});
var CreditConsumptionSettingsPatch = CreditConsumptionSettings.partial().extend({
  creditRateBps: CreditRateBps.nullable().optional(),
  market: RateMarket.optional()
}).refine((input2) => input2.market === void 0 || input2.creditRateBps !== void 0).refine((input2) => input2.creditPreflightEnabled !== void 0 || input2.creditRateBps !== void 0);
var CreditConsumptionErrorCode = external_exports.enum(["credit_required", "credit_accounting_unavailable"]);
var CreditRequiredReason = external_exports.enum(["member_monthly_limit"]);
var CreditRequiredBody = external_exports.object({
  code: external_exports.literal("credit_required"),
  ownerType: BillingOwnerType,
  ownerId: external_exports.string().min(1),
  rechargePath: external_exports.string().regex(/^\/billing(?:\?[^#]*)?$/),
  reason: CreditRequiredReason.optional(),
  traceId: external_exports.string().optional()
}).strict();
var operations4 = {
  getSettings: { method: "GET", path: "/billing/consumption/settings", in: external_exports.object({}).strict(), out: CreditConsumptionSettings },
  getPlatformSettings: { method: "GET", path: "/platform/billing/consumption/settings", in: external_exports.object({}).strict(), out: PlatformCreditConsumptionSettings },
  updatePlatformSettings: { method: "PATCH", path: "/platform/billing/consumption/settings", in: CreditConsumptionSettingsPatch, out: PlatformCreditConsumptionSettings }
};
var CreditNativeUnit = external_exports.enum(["image", "pixel", "millisecond", "microsecond", "character", "request"]);
var PositiveIntegerString = external_exports.string().regex(/^[1-9][0-9]{0,17}$/);
var NativeCreditTariff = external_exports.object({
  modelProvider: external_exports.string().min(1).max(128).refine((value) => value !== "bailian-image", { message: "image_tariffs_require_global_image_schedule_cas" }),
  modelId: external_exports.string().min(1).max(256),
  unit: CreditNativeUnit,
  pricingBasis: external_exports.object({
    source: external_exports.enum(["operator", "supplier-markup", "legacy-consolidation"]),
    retailSnapshotId: external_exports.string().min(1).max(128).optional(),
    markup: external_exports.number().int().positive().optional(),
    supplierRegion: external_exports.string().min(1).max(64).optional(),
    supplierCurrency: external_exports.literal("CNY").optional(),
    supplierMicros: external_exports.string().regex(/^[1-9][0-9]*$/).optional(),
    supplierQuantum: PositiveIntegerString.optional(),
    catalogVersion: external_exports.string().min(1).max(128).optional(),
    sku: external_exports.string().min(1).max(128).optional(),
    amountMinor: external_exports.number().int().positive().optional(),
    credits: external_exports.number().int().positive().optional(),
    legacyRowCount: external_exports.number().int().nonnegative().optional(),
    legacyVersionCount: external_exports.number().int().nonnegative().optional()
  }).strict().optional(),
  quantum: PositiveIntegerString,
  hundredthsPerQuantum: PositiveIntegerString,
  version: external_exports.string().min(1).max(128)
}).strict();
var nativeTariffOperations = {
  getImagePricingBasis: { method: "GET", path: "/platform/billing/consumption/image-pricing-basis", in: external_exports.object({ orgId: external_exports.string().min(1).max(128) }).strict(), out: PricingCatalog },
  listNativeTariffs: { method: "GET", path: "/platform/billing/consumption/native-tariffs", in: external_exports.object({}).strict(), out: external_exports.object({ items: external_exports.array(NativeCreditTariff) }).strict() },
  upsertNativeTariff: { method: "PUT", path: "/platform/billing/consumption/native-tariffs", in: NativeCreditTariff, out: NativeCreditTariff }
};
var GlobalImageModelId = external_exports.enum(["z-image-turbo", "qwen-image-3.0", "qwen-image-3.0-pro"]);
var GLOBAL_IMAGE_CUSTOMER_FEN = { "z-image-turbo": "25", "qwen-image-3.0": "50", "qwen-image-3.0-pro": "100" };
var GlobalImageTariffRow = external_exports.object({
  modelProvider: external_exports.literal("bailian-image"),
  modelId: GlobalImageModelId,
  unit: external_exports.literal("image"),
  customerAmountMinor: external_exports.enum(["25", "50", "100"]),
  currency: external_exports.literal("CNY"),
  quantum: external_exports.literal("1"),
  hundredthsPerQuantum: PositiveIntegerString,
  version: external_exports.string().min(1).max(128),
  catalogVersion: external_exports.string().min(1).max(128)
}).strict().superRefine((row, ctx) => {
  if (row.customerAmountMinor !== GLOBAL_IMAGE_CUSTOMER_FEN[row.modelId]) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, message: "fixed_image_price_mismatch", path: ["customerAmountMinor"] });
});
var GlobalImageTariffSchedule = external_exports.object({ scope: external_exports.literal("global"), revision: external_exports.string().min(1).max(128).nullable(), items: external_exports.array(GlobalImageTariffRow) }).strict().superRefine((schedule, ctx) => {
  if (schedule.revision === null ? schedule.items.length !== 0 : schedule.items.length !== 3 || new Set(schedule.items.map((row) => row.modelId)).size !== 3 || new Set(schedule.items.map((row) => row.catalogVersion)).size !== 1)
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, message: "complete_global_image_schedule_required", path: ["items"] });
});
var ActivateGlobalImageTariffs = external_exports.object({ expectedRevision: external_exports.string().min(1).max(128).nullable(), expectedCatalogVersion: external_exports.string().min(1).max(128) }).strict();
var globalImageTariffOperations = {
  list: { method: "GET", path: "/platform/billing/consumption/global-native-tariffs", in: external_exports.object({}).strict(), out: GlobalImageTariffSchedule },
  activate: { method: "PUT", path: "/platform/billing/consumption/global-native-tariffs", in: ActivateGlobalImageTariffs, out: GlobalImageTariffSchedule }
};

// packages/contracts/src/generation-stream.ts
var GenerationStreamAttempt = external_exports.object({ type: external_exports.literal("attempt"), attempt: external_exports.number().int().positive() }).strict();
var GenerationStreamStage = external_exports.object({ type: external_exports.literal("stage"), stage: external_exports.string().min(1) }).strict();
var GenerationStreamDelta = external_exports.object({ type: external_exports.literal("delta"), delta: external_exports.string() }).strict();
var GenerationStreamCompleted = external_exports.object({ type: external_exports.literal("completed"), source: external_exports.unknown() }).strict();
var GenerationStreamFailed = external_exports.object({ type: external_exports.literal("failed"), reasonCode: external_exports.string().min(1) }).strict();

// packages/contracts/src/research.ts
var ResearchKind = external_exports.enum(["desk", "comp", "reg", "cust"]);
var ResearchDepth = external_exports.enum(["fast", "std", "deep"]);
var SourceKind = external_exports.enum([
  "\u5B98\u65B9\u4E0E\u76D1\u7BA1",
  "\u884C\u4E1A\u62A5\u544A",
  "\u5A92\u4F53\u62A5\u9053",
  "\u5185\u90E8\u6D1E\u5BDF\u5E93",
  "\u672C\u573A\u8F6C\u5199"
]);
var Deliverable = external_exports.enum(["\u7814\u7A76\u7B80\u62A5", "\u8BC1\u636E\u8868", "\u7ED3\u8BBA\u5361", "\u5BF9\u6BD4\u8868"]);
var ConflictAction = external_exports.enum(["\u4EE5\u6837\u672C\u4E3A\u51C6", "\u518D\u8865\u4E00\u8DEF\u68C0\u7D22", "\u4E0A\u53F0\u8BA8\u8BBA"]);
var SOURCE_KIND_SHORTHAND_PENDING = {
  fullNames: SourceKind.options,
  shorthandsSeen: ["\u5B98\u65B9", "\u884C\u4E1A", "\u5A92\u4F53", "\u76D1\u7BA1\u5E74\u62A5", "\u5224\u4F8B\u68C0\u7D22"],
  why: "Q-7 unruled: the shorthand vocabulary is neither a subset nor a renaming of the full one; two full names have no shorthand at all"
};
var ResearchError = external_exports.enum([
  /* ── ① identity 束同码同义 ────────────────────────────────────── */
  /**
   * ⚠ **正常状态不是异常**（identity I-11）：一个不在本项目里的人读研究，
   *   这是「你没有这个上下文」，不是「你被拒绝了」。
   * ⚠ `usecases.md` 零节写的是 `FORBIDDEN_ROLE`（声称来自 `project` / `org-admin`），
   *   **全仓无此字面量**。本文件改用真实存在的两条 identity 码。见 `KNOWN_CONTRACT_GAPS.R1`。
   */
  "NO_PROJECT_ROLE",
  /** 有角色但该角色不含此动作。**N-10 的观察者写端口走的就是它** */
  "PROJECT_ROLE_INSUFFICIENT",
  /* ── ② skills 束（已签核）同码同义 ────────────────────────────── */
  /**
   * Scout 所用模型不可达（`uc-24-1` E1 / `uc-24-2`）。
   * ⚠ **不得静默换模型**（`skills.ts` 对该码的原注逐字）。
   * ⚠ `usecases.md` 说它来自 `agent-runtime`——**核过了，它在 `skills.SkillError` 里**，
   *   `agent-runtime.AgentRuntimeError` 没有这个成员。见 `KNOWN_CONTRACT_GAPS.R1`。
   */
  "MODEL_UNAVAILABLE",
  /* ── ③ 声称复用、实则本文件首次声明 ───────────────────────────── */
  /**
   * 检索执行失败（`uc-24-2` E1 / `uc-24-5` E1）。
   * ⚠ `usecases.md` 声称来自 `agent-runtime`（已签核）——**那束里没有这个字面量**，
   *   最接近的是 `AGENT_DEPENDENCY_FAILED`（agent 依赖失败），**语义不同**：
   *   一次检索跑挂 ≠ 它依赖的东西挂了。⇒ 本文件是第一处声明。
   * ⚠ **部分完成的结果必须可见**（`uc-24-2` E1）：这个码是**单路失败**的载体，
   *   不是「整单失败」——`runResearch.out.partial` 才是那条不变量的可断言面。
   */
  "AGENT_RUN_FAILED",
  /** 引导式研究会话不存在或对当前用户不可见；两种情况共用同一外部结果。 */
  "RESEARCH_NOT_FOUND",
  /** 创建时指定的协作者不是当前组织成员。 */
  "INVALID_RESEARCH_COLLABORATOR",
  /** 同一创建幂等键被用于不同的 brief 或协作者集合。 */
  "RESEARCH_CREATE_REPLAY_MISMATCH",
  /** 人工确认所基于的候选版本已被另一轮生成或确认替换。 */
  "RESEARCH_CHECKPOINT_CONFLICT",
  /** 生命周期操作未按已确认的大纲与研究阶段顺序执行。 */
  "RESEARCH_STAGE_CONFLICT",
  /** 报告大纲只能基于已经由人确认的研究方向生成。 */
  "RESEARCH_DIRECTIONS_NOT_CONFIRMED",
  /** Guided Research Graph 服务暂时不可用。 */
  "RESEARCH_WORKFLOW_UNAVAILABLE",
  /** 节点尚未由服务端工作流解锁。 */
  "RESEARCH_NODE_LOCKED",
  /** 命令节点与服务端当前节点不一致。 */
  "RESEARCH_NODE_MISMATCH",
  /** 命令基于的 Graph 版本已过期。 */
  "RESEARCH_GRAPH_VERSION_CONFLICT",
  /** 当前节点提交的完整前端状态未通过严格校验。 */
  "RESEARCH_NODE_STATE_INVALID",
  "RESEARCH_EVIDENCE_BUDGET_EXCEEDED",
  "RESEARCH_REPORT_QUALITY_INSUFFICIENT",
  /** 同一个 requestId 被用于不同的命令载荷。 */
  "RESEARCH_IDEMPOTENCY_REPLAY_MISMATCH",
  /** 命令引用了当前 revision 不可用的下游内容。 */
  "RESEARCH_CONTENT_REFERENCE_INVALID",
  /** 当前研究任务没有可重试的失败项。 */
  "RESEARCH_TASK_NOT_RETRYABLE",
  /**
   * 证据所依赖的访谈引述已被撤回（X-C）。
   * ⚠ `usecases.md` 声称来自 `interview`（已签核）——**那束里没有这个字面量**；
   *   它有的是 `WITHDRAWAL_IN_PROGRESS` / `ERASURE_NOT_COMPLETE`（撤回**流程**的两态），
   *   而本束要表达的是「引述已经没了，这条证据不能再用」。⇒ 本文件是第一处声明。
   * ⚠ **失效 SLA 在对方**（`interview` 是撤回链的单一事实源），
   *   本束一个天数都不复述——本仓已因复述撤回链 SLA 漂移过一次。
   */
  "QUOTE_REVOKED",
  /**
   * 观察者试图经由研究结论间接读到本场逐字稿原文（X-B）。
   * ⚠ `usecases.md` 声称来自 `recording`（已签核）——**那束里没有这个字面量**。
   *   ⇒ 本文件是第一处声明。**判定仍属 `recording`**（可见性的单一事实源），
   *   本束只是它的投影：`SourceKind` 含 `本场转写` 时的读取要向那束求交。
   */
  "SOURCE_OUT_OF_SCOPE",
  /* ── ④ 本束新增（usecases.md 零节，六条）──────────────────────── */
  /**
   * **N-1**：结论无外部来源却调入库。
   * 项目侧列表页副标题逐字「结论必须**挂着外部来源**才能进洞察库」`[原型 @15,326,937B]`。
   * ⚠ 与下一条**必须分开**：这是**缺出处**（可补），下一条是**有出处但相互矛盾**（要判定）。
   *   合并会让用户走错补救路径。
   * ⚠ 阻断必须是**机械的**（`uc-24-4` R12.1）：灰按钮在 API 层挡不住任何东西。
   */
  "NO_EXTERNAL_SOURCE",
  /** **N-2**：「争议 / 不确定」段的条目调入库。段 ② 的条目**永不**入库 */
  "EVIDENCE_IS_DISPUTED",
  /**
   * **N-5**：冲突未经**人**判定却调入库。
   * ⚠ 与 `EVIDENCE_IS_DISPUTED` 的区别：那是**单条**证据不确定，
   *   这是**两条结论互斥**且**等人判定**。系统替人拍板正是 N-5 要挡的。
   */
  "CONFLICT_PENDING_HUMAN",
  /**
   * **N-4**：检索请求越出 `sourcePrefs`。
   * ⚠ 这是**内部一致性违反**，不是权限问题——用一个权限码会误导用户去找管理员，
   *   而正确的下一步是「先改本研究的来源偏好配置」。
   */
  "SOURCE_PREF_VIOLATION",
  /** **N-7**：对已归档研究调写端口。⚠ 归档**不是**删除，也**不是**无权限 */
  "RESEARCH_ARCHIVED",
  /**
   * `uc-24-4` E2：入库成功但决策节点回流失败（节点已删 / 已关闭）。
   *
   * 🔴 **这是本束唯一在 `out` 里而不在任何 `err` 里的成员，而且必须如此。**
   * 它是**部分成功**：入库已经发生了。把它放进 `err` ⇒ 前端读到失败 ⇒ 回滚一次
   * **已经成功的入库**。`usecases.md` 零节末尾逐字点名这是「本节最容易做错的一条」。
   * ⇒ 它出现在 `promoteConclusionToInsight.out.nodeBackflow.reason` 上。
   */
  "DECISION_NODE_GONE"
]);
var ResearchConfig = external_exports.object({
  /** ① 研究场景 · 在什么处境下要这个答案 `[原型 @16,904,379B]` */
  scene: external_exports.string(),
  /** ② 要回答的问题 · 一句话，**可判定** `[原型 @16,904,542B]`。
   *  ⚠ 系统**不做**语义可判定性判定（`uc-24-1` E2），也**不许**发明一个「可判定性打分」 */
  question: external_exports.string().min(1),
  /** ③ 四类型 */
  kind: ResearchKind,
  /** ④ 三档时间盒 */
  depth: ResearchDepth,
  /**
   * ⑤ 来源偏好（多选）。
   * ⚠ **空数组的语义未定**（Q-5：等价于全选 / 拒绝创建 / 至少保留一项）
   *   ⇒ 这里**不加 `.min(1)`**：加上就是替 Q-5 裁了「拒绝创建」。→ `KNOWN_CONTRACT_GAPS.R4`
   */
  sourcePrefs: external_exports.array(SourceKind),
  /** ⑥ 交付形式（多选） */
  deliverables: external_exports.array(Deliverable),
  /** ⑦-a 挂到哪一组。`"all"` = 全场共用 `[原型 @16,905,760B]`。
   *  ⚠ 组长能否选 `"all"` → Q-3 未裁，本契约**不设权限分支** */
  groupRef: external_exports.union([external_exports.string(), external_exports.literal("all")]),
  /** ⑦-b 挂到哪个决策节点。`null` ⟺ 选了「不挂节点，**只存进洞察库**」`[原型 @16,906,274B]`。
   *  ⚠ **R7.4：「不挂节点」是一等公民选项，不是取消**——选它仍然产生洞察 */
  decisionNodeRef: external_exports.string().nullable()
}).strict();
var Research = external_exports.object({
  id: external_exports.string(),
  /** ⚠ `null` = Studio 独立发起（`usecases.md` 1.1 的 `projectRef` 注释逐字） */
  projectRef: external_exports.string().nullable(),
  config: ResearchConfig,
  /** ⚠ **值域未定**（Q-10）。见 `RESEARCH_STATUS_PENDING` —— 这个 `string` 是待裁标记 */
  status: external_exports.string(),
  /** **N-9**：提出方必须留痕（`[原型 @15,330,698B]`「林可提出」/ `uc-24-5` R3.3） */
  createdBy: external_exports.string(),
  createdAt: external_exports.string(),
  /** **N-7**：只归档不删除；`archivedAt` 非空后**被引用的证据仍不失效** */
  archivedAt: external_exports.string().nullable(),
  /** `关键 · 置顶`。⚠ 与结论区的「标为关键问题」是否同一动作 → Q-13 未裁，两者不合并 */
  pinned: external_exports.boolean()
}).strict();
var Evidence = external_exports.object({
  id: external_exports.string(),
  /** 一句可判定陈述，例：`审批周期中位数 11 个月` */
  claim: external_exports.string(),
  /** ⚠ **简称还是全称未定**（Q-7）⇒ `z.string()`。见 `SOURCE_KIND_SHORTHAND_PENDING` */
  sourceKind: external_exports.string(),
  /** 多态引用：外部来源 / 访谈引述 / 转写片段…。⚠ 指向访谈引述时受 X-C 的撤回链约束 */
  sourceRef: external_exports.string(),
  /** ⚠ `null` = 该行原型逐字给的是 `—`（例：「其余 12 条 · 含 3 条低可信度已标注 | —」）。
   *  **N-8：缺失渲染 `—` 而非 `0`**，所以这里是 `nullable` 不是默认 0 */
  confidence: external_exports.number().min(0).max(1).nullable(),
  /** 「去向」。⚠ **值域未定且归属未定**（Q-12）⇒ `z.string()`。见 `EVIDENCE_DISPOSITION_PENDING` */
  disposition: external_exports.string()
}).strict();
var ResearchRun = external_exports.object({
  id: external_exports.string(),
  researchId: external_exports.string(),
  /**
   * 计划的检索路数（来自 `depth`：fast 3 / std 6 / deep 12）与**实际完成**的路数。
   * ⚠ **E1 的可断言面**：`completedRoutes < plannedRoutes` 时
   *   「已完成路的结果**必须可见**」——把它做成一个整体 200/500 就表达不了。
   */
  plannedRoutes: external_exports.number().int().positive(),
  completedRoutes: external_exports.number().int().nonnegative(),
  /** 失败路的原因。⚠ 空数组 = 无失败；**失败不得呈现为「没有结果」** */
  failedRoutes: external_exports.array(
    external_exports.object({ route: external_exports.number().int().nonnegative(), reason: ResearchError }).strict()
  ),
  /**
   * 步骤①的按类别计数（`官方 6 / 行业 5 / 媒体 12`）。
   * ⚠ 写成数组而不是对象，理由同 `files.ts` 的 `sourceCounts`：
   *   键的值域未定（Q-7）时，对象形状会把一套未定的键固化进 OpenAPI。
   */
  sourceCounts: external_exports.array(
    external_exports.object({ sourceKind: external_exports.string(), count: external_exports.number().int().nonnegative() }).strict()
  ),
  /** 步骤②：交叉验证标为不确定的条数 */
  conflictsMarked: external_exports.number().int().nonnegative()
}).strict();
var ResearchResult = external_exports.object({
  /** 段 ① **关键发现**：每条一句可判定陈述。空数组是**合法**的（E2 / E3） */
  keyFindings: external_exports.array(external_exports.string()),
  /** 段 ② **争议 / 不确定**。⚠ 这一段的条目**永不入洞察库**（N-2） */
  disputed: external_exports.array(external_exports.string()),
  /** 段 ③ **外部来源**。⚠ **N-3：这里没有任何过滤参数**——低置信必须出现在其中 */
  externalSources: external_exports.array(Evidence),
  /** 段 ④ **研究结论**。`null` = 尚未产出（A2 运行中 / E2 零来源 / E3 全低置信） */
  conclusion: external_exports.string().nullable(),
  /**
   * 段 ④ 是**数据需求说明**而不是结论（E2）。
   * ⚠ 没有这个布尔，「框架/数据需求说明」和「结论」在响应里长得一模一样，
   *   而 R7 的通用硬规则是「没有数据时**不能生成真实结论**」——那条规则就不可断言了。
   */
  isDataRequest: external_exports.boolean()
}).strict();
var CandidateInsight = external_exports.object({
  id: external_exports.string(),
  researchId: external_exports.string(),
  conclusionId: external_exports.string(),
  /**
   * **N-3 的下游一半**：低置信来源**随之带过去并保持标注**。
   * ⚠ 这里携带的是**证据本身**而不是一个 `sourceCount` 数字：
   *   数字表达不了「入库后的洞察上仍能读到该来源与其置信度」（V3 / 24-4 R12.3）。
   */
  evidence: external_exports.array(Evidence),
  /** ⚠ **值域未定**（Q-10 同族）：「待入定题池」「待送综合 Studio 验证」是原型给的两串文案 */
  candidateStatus: external_exports.string()
}).strict();
var ResearchConflict = external_exports.object({
  id: external_exports.string(),
  researchId: external_exports.string(),
  /** 冲突正文，例：「行业报告说平均 7 个月，项目样本中位 9.5 个月」 */
  statement: external_exports.string(),
  /**
   * agent 的建议正文（原型逐字「建议以样本为准，报告标为参考」）。
   * 🔴 **N-6：它是一段文字，不是一个预选值。**
   *   本对象刻意**没有** `suggestedAction: ConflictAction` 这样的字段——
   *   一旦有了它，前端把它渲染成预选/高亮/倒计时只是时间问题，
   *   而那正是「系统替人拍板」。三个动作**永远是三个平权的选项**。
   */
  agentSuggestion: external_exports.string(),
  /** 三个可选动作。⚠ **恒为全集三项，且无序无预选**（N-6） */
  actions: external_exports.array(ConflictAction),
  /** `null` = 待判定。非空 = 已由**人**判定（N-5） */
  resolution: external_exports.object({
    action: ConflictAction,
    /** **N-9 / R6：谁在何时选了哪一条**，且**不可静默删除**（`uc-24-5` R6） */
    actorUserId: external_exports.string(),
    resolvedAt: external_exports.string()
  }).strict().nullable()
}).strict();
var GuidedResearchStage = external_exports.enum([
  "brief",
  "directions",
  "outline",
  "researching",
  "report",
  "failed"
]);
var GuidedResearchBrief = external_exports.object({
  topic: external_exports.string().trim().min(1).max(200),
  goal: external_exports.string().trim().min(1).max(4e4),
  timeRange: external_exports.string().trim().max(200),
  region: external_exports.string().trim().max(200),
  focus: external_exports.string().trim().max(4e4)
}).strict();
var ResearchDetailItems = external_exports.array(external_exports.string().trim().min(1).max(1e3)).max(12);
var GuidedResearchDirection = external_exports.object({
  id: external_exports.string().trim().min(1),
  title: external_exports.string().trim().min(1).max(200),
  description: external_exports.string().trim().min(1).max(2e3),
  decisionQuestions: ResearchDetailItems.optional(),
  hypotheses: ResearchDetailItems.optional(),
  comparisonDimensions: ResearchDetailItems.optional(),
  evidenceNeeds: ResearchDetailItems.optional(),
  enabled: external_exports.boolean(),
  order: external_exports.number().int().nonnegative()
}).strict();
var GuidedResearchDirectionGenerationResponse = external_exports.object({
  directions: external_exports.array(GuidedResearchDirection).min(1)
}).strict();
var GuidedResearchOutlineSubsection = external_exports.object({
  id: external_exports.string().trim().min(1).max(200),
  title: external_exports.string().trim().min(1).max(200),
  questions: ResearchDetailItems.min(1)
}).strict();
var GuidedResearchOutlineSection = external_exports.object({
  id: external_exports.string().trim().min(1),
  title: external_exports.string().trim().min(1).max(200),
  questions: external_exports.array(external_exports.string().trim().min(1).max(1e3)).min(1),
  objective: external_exports.string().trim().min(1).max(2e3).optional(),
  analysisApproach: external_exports.string().trim().min(1).max(2e3).optional(),
  expectedOutput: external_exports.string().trim().min(1).max(2e3).optional(),
  subsections: external_exports.array(GuidedResearchOutlineSubsection).min(1).max(8).refine((items) => new Set(items.map((item) => item.id)).size === items.length).optional(),
  enabled: external_exports.boolean(),
  order: external_exports.number().int().nonnegative()
}).strict();
var versionedCheckpoint = (item) => external_exports.object({
  candidateVersion: external_exports.number().int().positive().nullable(),
  confirmedVersion: external_exports.number().int().positive().nullable(),
  versions: external_exports.array(external_exports.object({
    version: external_exports.number().int().positive(),
    items: external_exports.array(item).min(1),
    createdAt: external_exports.string(),
    confirmedAt: external_exports.string().nullable()
  }).strict())
}).strict();
var GuidedResearchDirectionsCheckpoint = versionedCheckpoint(GuidedResearchDirection);
var GuidedResearchOutlineCheckpoint = versionedCheckpoint(GuidedResearchOutlineSection);
var ResearchNode = external_exports.enum(["brief", "directions", "outline", "research", "report"]);
var ResearchNodeAction = external_exports.enum([
  "save",
  "generate",
  "confirm",
  "start",
  "retry",
  "reconfirm",
  "complete"
]);
var BriefNodeInputState = external_exports.object({
  name: external_exports.string().trim().min(1).max(100),
  tags: external_exports.array(external_exports.string().trim().min(1).max(20)).max(5).refine((tags) => new Set(tags).size === tags.length, "research tags must be unique"),
  topic: external_exports.string().trim().min(1).max(200),
  objective: GuidedResearchBrief.shape.goal,
  timeRange: external_exports.string().trim().max(200),
  geography: external_exports.string().trim().max(200),
  focus: GuidedResearchBrief.shape.focus
}).strict();
var uniqueIds = (ids) => new Set(ids).size === ids.length;
var hasContiguousOrder = (items) => items.map((item) => item.order).sort((left, right) => left - right).every((order, index) => order === index);
var DirectionsNodeInputState = external_exports.object({
  directions: external_exports.array(GuidedResearchDirection).min(1)
}).strict().refine((state) => state.directions.some((direction) => direction.enabled), "at least one direction must be enabled").refine((state) => uniqueIds(state.directions.map((direction) => direction.id)), "direction ids must be unique").refine((state) => hasContiguousOrder(state.directions), "direction order must be contiguous from zero");
var GuidedResearchWorkflowOutlineSection = external_exports.object({
  id: external_exports.string().trim().min(1),
  title: external_exports.string().trim().min(1).max(200),
  description: external_exports.string().trim().min(1).max(2e3),
  researchQuestions: external_exports.array(external_exports.string().trim().min(1).max(1e3)).min(1),
  order: external_exports.number().int().nonnegative()
}).strict();
var GuidedResearchOutlineGenerationResponse = external_exports.object({
  sections: external_exports.array(GuidedResearchWorkflowOutlineSection).min(1)
}).strict();
var OutlineNodeInputState = external_exports.object({
  sections: external_exports.array(GuidedResearchWorkflowOutlineSection).min(1)
}).strict().refine((state) => uniqueIds(state.sections.map((section) => section.id)), "outline section ids must be unique").refine((state) => hasContiguousOrder(state.sections), "outline section order must be contiguous from zero");
var ResearchNodeInputState = external_exports.object({
  acceptedSourceIds: external_exports.array(external_exports.string().trim().min(1)).refine(uniqueIds, "accepted source ids must be unique"),
  excludedSourceIds: external_exports.array(external_exports.string().trim().min(1)).refine(uniqueIds, "excluded source ids must be unique")
}).strict().refine(
  (state) => !state.acceptedSourceIds.some((id2) => state.excludedSourceIds.includes(id2)),
  "accepted and excluded source ids must not overlap"
);
var ReportNodeInputState = external_exports.object({
  title: external_exports.string().trim().min(1).max(200),
  revisionInstruction: external_exports.string().trim().max(2e3)
}).strict();
var nodeCommandBase = {
  sessionId: external_exports.string().trim().min(1),
  action: ResearchNodeAction,
  requestId: external_exports.string().trim().min(1).max(200),
  expectedGraphVersion: external_exports.number().int().nonnegative()
};
var GuidedResearchNodeCommand = external_exports.discriminatedUnion("node", [
  external_exports.object({ ...nodeCommandBase, node: external_exports.literal("brief"), nodeState: BriefNodeInputState }).strict(),
  external_exports.object({ ...nodeCommandBase, node: external_exports.literal("directions"), nodeState: DirectionsNodeInputState }).strict(),
  external_exports.object({ ...nodeCommandBase, node: external_exports.literal("outline"), nodeState: OutlineNodeInputState }).strict(),
  external_exports.object({ ...nodeCommandBase, node: external_exports.literal("research"), nodeState: ResearchNodeInputState }).strict(),
  external_exports.object({ ...nodeCommandBase, node: external_exports.literal("report"), nodeState: ReportNodeInputState }).strict()
]);
var GuidedResearchNodeStatus = external_exports.enum([
  "locked",
  "draft",
  "running",
  "ready",
  "confirmed",
  "failed",
  "stale",
  "completed"
]);
var GuidedResearchNodeMeta = external_exports.object({
  status: GuidedResearchNodeStatus,
  version: external_exports.number().int().nonnegative(),
  confirmedVersion: external_exports.number().int().nonnegative().nullable(),
  contentVersionId: external_exports.string().nullable(),
  /**
   * 产出这一节内容的模型 id。
   *
   * ⚠ 2026-09-21 之前这里是 `z.literal("qwen3.7-plus")`——契约**把一个部署配置钉成了
   *   协议**。后果不是不雅：Guided Research 的模型 id 本来就可由
   *   `KERNEL_GUIDED_RESEARCH_MODEL_ID` / `KERNEL_MODEL_ID` 配置（见
   *   `application/research/guided-model-config.ts` 与 docs/research/guided-runtime.md），
   *   于是任何把它配成别的值的部署，响应都会被全局 ValidationPipe 判非法 → 500。
   *   WorkspaceX Local（模型池里只有 `qwen3.5:4b`）与云端的 personal-local 组织
   *   （承诺只走本机/自托管端点）**必然**落在这一档里。
   *   契约要说的是「用了哪个模型」，不是「必须是哪个模型」。
   */
  modelId: external_exports.string().min(1).nullable(),
  modelInvocationId: external_exports.string().nullable(),
  modelOutputSchemaVersion: external_exports.string().nullable(),
  confirmedAt: external_exports.string().nullable(),
  updatedAt: external_exports.string(),
  errorCode: external_exports.string().nullable()
}).strict();
var GuidedResearchSkillProjection = external_exports.object({
  threadId: external_exports.string(),
  activeNode: ResearchNode,
  summaryId: external_exports.string().nullable(),
  recentMessageIds: external_exports.array(external_exports.string()),
  activeProposalId: external_exports.string().nullable(),
  proposalStatus: external_exports.enum(["none", "proposed", "applied_to_draft", "rejected", "committed", "stale"])
}).strict();
var GuidedResearchSkillDraft = external_exports.discriminatedUnion("node", [
  external_exports.object({ node: external_exports.literal("brief"), value: GuidedResearchBrief }).strict(),
  external_exports.object({ node: external_exports.literal("directions"), value: external_exports.array(GuidedResearchDirection) }).strict(),
  external_exports.object({ node: external_exports.literal("outline"), value: external_exports.array(GuidedResearchOutlineSection) }).strict(),
  external_exports.object({
    node: external_exports.literal("research"),
    value: external_exports.object({
      acceptedSourceIds: external_exports.array(external_exports.string()),
      excludedSourceIds: external_exports.array(external_exports.string())
    }).strict()
  }).strict(),
  external_exports.object({
    node: external_exports.literal("report"),
    value: external_exports.object({ reportSummary: external_exports.string().max(2e4) }).strict()
  }).strict()
]);
var GuidedResearchSkillTurnResponse = external_exports.object({
  assistantMessage: external_exports.string().trim().min(1).max(1e4),
  proposal: GuidedResearchSkillDraft,
  /** 同 `GuidedResearchNodeMeta.modelId`：报出用了哪个模型，不规定必须是哪个。 */
  modelId: external_exports.string().min(1),
  modelInvocationId: external_exports.string().min(1)
}).strict();
var GuidedResearchNodeSummaries = external_exports.object({
  brief: GuidedResearchNodeMeta,
  directions: GuidedResearchNodeMeta,
  outline: GuidedResearchNodeMeta,
  research: GuidedResearchNodeMeta,
  report: GuidedResearchNodeMeta
}).strict();
var GuidedResearchWorkflowProjection = external_exports.object({
  sessionId: external_exports.string(),
  graphVersion: external_exports.number().int().nonnegative(),
  revision: external_exports.number().int().positive(),
  currentNode: ResearchNode,
  availableNodes: external_exports.array(ResearchNode),
  nodeSummaries: GuidedResearchNodeSummaries,
  activeNodeState: external_exports.union([
    BriefNodeInputState,
    DirectionsNodeInputState,
    OutlineNodeInputState,
    ResearchNodeInputState,
    ReportNodeInputState
  ]),
  nodeStateVersions: external_exports.object({
    brief: external_exports.number().int().nonnegative().optional(),
    directions: external_exports.number().int().nonnegative().optional(),
    outline: external_exports.number().int().nonnegative().optional(),
    research: external_exports.number().int().nonnegative().optional(),
    report: external_exports.number().int().nonnegative().optional()
  }).strict(),
  skill: GuidedResearchSkillProjection,
  interrupt: external_exports.object({
    node: ResearchNode,
    allowedActions: external_exports.array(ResearchNodeAction)
  }).strict().nullable()
}).strict();
var guidedWorkflowErrors = [
  "RESEARCH_NOT_FOUND",
  "RESEARCH_WORKFLOW_UNAVAILABLE",
  "RESEARCH_NODE_LOCKED",
  "RESEARCH_NODE_MISMATCH",
  "RESEARCH_GRAPH_VERSION_CONFLICT",
  "RESEARCH_NODE_STATE_INVALID",
  "RESEARCH_EVIDENCE_BUDGET_EXCEEDED",
  "RESEARCH_REPORT_QUALITY_INSUFFICIENT",
  "RESEARCH_IDEMPOTENCY_REPLAY_MISMATCH",
  "RESEARCH_CONTENT_REFERENCE_INVALID",
  "RESEARCH_TASK_NOT_RETRYABLE",
  "RESEARCH_WORKFLOW_BUSY",
  "RESEARCH_WORKFLOW_PAUSED",
  "RESEARCH_REVISION_CONFLICT",
  "RESEARCH_SOURCE_ACCESS_DENIED",
  "RESEARCH_MODEL_GENERATION_REQUIRED",
  "RESEARCH_TASKS_INCOMPLETE",
  "RESEARCH_SOURCES_REQUIRED",
  "RESEARCH_SEARCH_NOT_CONFIGURED",
  "RESEARCH_SEARCH_UNAVAILABLE",
  "RESEARCH_SEARCH_PARTIAL_FAILURE",
  "RESEARCH_SEARCH_NO_RELEVANT_SOURCES",
  "RESEARCH_SOURCE_RELEVANCE_INVALID"
];
var GuidedResearchMetadata = external_exports.object({
  title: external_exports.string().trim().min(1).max(100),
  tags: external_exports.array(external_exports.string().trim().min(1).max(20)).max(5).refine((tags) => new Set(tags).size === tags.length, "research tags must be unique")
});
var GuidedResearchSession = external_exports.object({
  sessionId: external_exports.string(),
  title: external_exports.string(),
  tags: external_exports.array(external_exports.string().trim().min(1).max(20)).max(5).default([]),
  brief: GuidedResearchBrief,
  briefVersion: external_exports.number().int().positive().default(1),
  briefConfirmedAt: external_exports.string().nullable().default(null),
  directions: GuidedResearchDirectionsCheckpoint.default({ candidateVersion: null, confirmedVersion: null, versions: [] }),
  outline: GuidedResearchOutlineCheckpoint.default({ candidateVersion: null, confirmedVersion: null, versions: [] }),
  /** 服务端断点事实；客户端只能读取，不能在创建时指定。 */
  stage: GuidedResearchStage,
  /** 失败态仍指向最近稳定阶段；首页只按这个服务端字段恢复。 */
  resumeStage: GuidedResearchStage.exclude(["failed"]),
  status: external_exports.enum(["active", "completed", "failed"]),
  progress: external_exports.number().int().min(0).max(100),
  sourceCount: external_exports.number().int().min(0),
  reportId: external_exports.string().nullable(),
  createdAt: external_exports.string(),
  updatedAt: external_exports.string()
}).strict();
var GuidedResearchTaskDetails = {
  title: external_exports.string().trim().min(1).max(500),
  objective: external_exports.string().trim().min(1).max(2e3),
  deliverables: external_exports.array(external_exports.string().trim().min(1).max(1e3)).min(1).max(12)
};
var GuidedResearchPlanDescription = external_exports.object({
  overview: external_exports.string().trim().min(1).max(5e3),
  optimizedQuestion: external_exports.string().trim().min(1).max(3e3)
}).strict();
var GuidedResearchPlanModelOutput = GuidedResearchPlanDescription.extend({
  tasks: external_exports.array(external_exports.object({ sectionId: external_exports.string(), query: external_exports.string().trim().min(1).max(1e3), ...GuidedResearchTaskDetails }).strict()).min(1).max(60)
}).strict();
var GUIDED_RESEARCH_SEARCH_ATTEMPT_LIMIT = 12;
var GuidedResearchSearchRecoveryModelOutput = external_exports.object({
  queries: external_exports.array(external_exports.string().trim().min(1).max(300)).min(1).max(2)
}).strict();
var GuidedResearchConversationModelOutput = external_exports.object({
  assistantMessage: external_exports.string().min(1).max(1e4),
  value: external_exports.unknown(),
  action: external_exports.enum(["save", "generate", "start", "retry", "confirm", "complete"]).optional()
}).strict();
var GuidedResearchSearchProviderResponse = external_exports.object({ results: external_exports.array(external_exports.object({
  title: external_exports.string().trim().min(1),
  url: external_exports.string().url(),
  snippet: external_exports.string()
})) });
var GuidedResearchSourcePresentation = external_exports.object({
  title: external_exports.string().trim().min(1).max(300),
  summary: external_exports.string().trim().min(1).max(600)
}).strict();
var GuidedResearchDocument = external_exports.object({
  url: external_exports.string().url(),
  retrievedAt: external_exports.string(),
  text: external_exports.string().min(1).max(6e4),
  contentHash: external_exports.string().regex(/^[a-f0-9]{64}$/),
  contentKind: external_exports.enum(["html", "pdf", "text"]),
  truncated: external_exports.boolean(),
  /** Extracted from fetched body, never from the search-provider snippet. */
  summary: external_exports.string().trim().min(1).max(2e3).optional()
}).strict();
var GuidedResearchSource = external_exports.object({
  id: external_exports.string().min(1),
  taskId: external_exports.string().min(1),
  taskIds: external_exports.array(external_exports.string().min(1)).optional(),
  title: external_exports.string().min(1),
  url: external_exports.string().url().refine((url) => /^https?:\/\//.test(url)),
  content: external_exports.string().min(1).max(3e4),
  retrievedAt: external_exports.string(),
  decision: external_exports.enum(["pending", "accepted", "excluded"]),
  presentation: GuidedResearchSourcePresentation.optional(),
  document: GuidedResearchDocument.optional(),
  documentError: external_exports.enum(["blocked", "unavailable", "unsupported", "empty", "too_large"]).optional(),
  // Server-owned provenance; absent on legacy search results until rechecked.
  relevanceBasis: external_exports.string().regex(/^[a-f0-9]{64}$/).optional(),
  addedByUser: external_exports.boolean().optional()
}).strict();
var GuidedResearchTask = external_exports.object({
  title: GuidedResearchTaskDetails.title.optional(),
  objective: GuidedResearchTaskDetails.objective.optional(),
  deliverables: GuidedResearchTaskDetails.deliverables.optional(),
  id: external_exports.string().min(1),
  sectionId: external_exports.string().min(1),
  questionId: external_exports.string().min(1).optional(),
  query: external_exports.string().trim().min(1).max(1e3),
  status: external_exports.enum(["pending", "running", "succeeded", "failed"]),
  attempts: external_exports.number().int().nonnegative(),
  errorCode: external_exports.string().nullable(),
  searchAttempts: external_exports.array(external_exports.object({
    query: external_exports.string().trim().min(1).max(1e3),
    status: external_exports.enum(["running", "succeeded", "failed"]),
    errorCode: external_exports.string().nullable()
  }).strict()).max(GUIDED_RESEARCH_SEARCH_ATTEMPT_LIMIT).optional()
}).strict();
var GuidedResearchEvidenceEvaluation = external_exports.object({
  sourceId: external_exports.string().min(1),
  chunkId: external_exports.string().min(1),
  irrelevant: external_exports.boolean(),
  matches: external_exports.array(external_exports.object({ questionId: external_exports.string().min(1), quote: external_exports.string().trim().min(1).max(600), insight: external_exports.string().trim().min(1).max(600), relevance: external_exports.enum(["direct", "context"]) }).strict()).max(256)
}).strict();
var GuidedResearchEvidenceModelOutput = external_exports.object({ evaluations: external_exports.array(GuidedResearchEvidenceEvaluation).min(1).max(8) }).strict();
var GuidedResearchQuestionParagraphModelOutput = external_exports.object({
  questionId: external_exports.string().min(1),
  body: external_exports.string().trim().min(30).max(1e4)
}).strict();
var GuidedResearchQuestionChapterModelOutput = external_exports.object({
  sectionId: external_exports.string().min(1),
  paragraphs: external_exports.array(GuidedResearchQuestionParagraphModelOutput).min(1).max(64)
}).strict();
var GuidedResearchChapterReviewModelOutput = external_exports.object({
  questions: external_exports.array(external_exports.object({ questionId: external_exports.string().min(1), status: external_exports.enum(["answered", "gap", "missing"]), rationale: external_exports.string().trim().min(1).max(1e3) }).strict()).max(64),
  supported: external_exports.boolean(),
  analysisDepth: external_exports.enum(["adequate", "shallow"]),
  issues: external_exports.array(external_exports.string().trim().min(1).max(1e3)).max(30)
}).strict();
var GuidedResearchReportSynthesisModelOutput = external_exports.object({
  title: external_exports.string().trim().min(1).max(200),
  summary: external_exports.string().trim().min(1).max(1e4),
  introduction: external_exports.string().trim().min(1).max(1e4),
  conclusion: external_exports.string().trim().min(1).max(15e3)
}).strict();
var GuidedResearchReport = GuidedResearchReportSynthesisModelOutput.partial({ introduction: true, conclusion: true }).extend({
  sections: external_exports.array(external_exports.object({
    sectionId: external_exports.string().min(1),
    body: external_exports.string().trim().min(1).max(2e4),
    // An evidence-gap chapter must not invent a citation to an unrelated source.
    sourceIds: external_exports.array(external_exports.string().min(1))
  }).strict()).min(1).max(30)
}).strict();
var GuidedResearchRuntimeDraft = external_exports.discriminatedUnion("node", [
  external_exports.object({ node: external_exports.literal("brief"), value: GuidedResearchBrief }).strict(),
  external_exports.object({ node: external_exports.literal("directions"), value: external_exports.array(GuidedResearchDirection).min(1).max(20).refine((items) => items.some((item) => item.enabled) && new Set(items.map((item) => item.id)).size === items.length) }).strict(),
  external_exports.object({ node: external_exports.literal("outline"), value: external_exports.array(GuidedResearchOutlineSection).min(1).max(30).refine((items) => items.some((item) => item.enabled) && new Set(items.map((item) => item.id)).size === items.length) }).strict(),
  external_exports.object({ node: external_exports.literal("research"), value: external_exports.array(external_exports.object({ id: external_exports.string(), decision: external_exports.enum(["pending", "accepted", "excluded"]) }).strict()) }).strict(),
  external_exports.object({ node: external_exports.literal("report"), value: GuidedResearchReport }).strict()
]);
var GuidedResearchEvidenceWarningBase = external_exports.object({
  batchIndex: external_exports.number().int().nonnegative(),
  sourceIds: external_exports.array(external_exports.string().min(1)).max(8),
  questionIds: external_exports.array(external_exports.string().min(1)).max(256)
}).strict();
var GuidedResearchProviderBatchRejection = GuidedResearchEvidenceWarningBase.extend({
  reason: external_exports.literal("batch_provider_content_rejected"),
  requestBasis: external_exports.string().regex(/^[a-f0-9]{64}$/),
  chunks: external_exports.array(external_exports.object({ sourceId: external_exports.string().min(1), chunkId: external_exports.string().min(1), contentHash: external_exports.string().regex(/^[a-f0-9]{64}$/) }).strict()).min(1).max(8)
});
var GuidedResearchEvidenceWarning = external_exports.discriminatedUnion("reason", [
  GuidedResearchEvidenceWarningBase.extend({ reason: external_exports.literal("invalid_model_evidence") }),
  GuidedResearchProviderBatchRejection
]);
var GuidedResearchQualityWarning = external_exports.object({
  sectionId: external_exports.string().min(1),
  issues: external_exports.array(external_exports.string().min(1).max(2e3)).min(1).max(100)
}).strict();
var GuidedResearchPreviousReport = external_exports.object({
  title: external_exports.string(),
  createdAt: external_exports.string(),
  report: GuidedResearchReport.nullable(),
  qualityWarnings: external_exports.array(GuidedResearchQualityWarning).max(30).optional(),
  draft: GuidedResearchReport.nullable().optional(),
  partial: external_exports.boolean().optional(),
  evidenceWarnings: external_exports.array(GuidedResearchEvidenceWarning).max(256).optional(),
  text: external_exports.string().max(1048576),
  chapters: GuidedResearchReport.shape.sections.min(0),
  sources: external_exports.array(GuidedResearchSource),
  outline: external_exports.array(GuidedResearchOutlineSection),
  aliases: external_exports.array(external_exports.object({ alias: external_exports.string().min(1), sourceId: external_exports.string().min(1) }).strict())
}).strict();
var GuidedResearchReportTimelineStep = external_exports.object({
  id: external_exports.string().min(1),
  stage: external_exports.enum(["evidence", "chapter", "review", "synthesis", "validation"]),
  sectionId: external_exports.string().min(1).optional(),
  status: external_exports.enum(["pending", "running", "retrying", "completed", "warning", "failed"]),
  attempts: external_exports.number().int().nonnegative(),
  completed: external_exports.number().int().nonnegative().optional(),
  total: external_exports.number().int().nonnegative().optional(),
  startedAt: external_exports.string().optional(),
  finishedAt: external_exports.string().optional(),
  reasonCode: external_exports.string().optional()
}).strict();
var GuidedResearchIntent = external_exports.object({
  decision: external_exports.string().trim().min(1).max(2e3),
  audience: external_exports.string().trim().max(500),
  timeframe: external_exports.object({
    from: external_exports.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value, "invalid calendar date").optional(),
    to: external_exports.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value, "invalid calendar date").optional()
  }).strict().refine((value) => !value.from || !value.to || value.from <= value.to, "timeframe.from must not be after timeframe.to"),
  deliverable: external_exports.string().trim().max(1e3),
  successCriteria: external_exports.array(external_exports.string().trim().min(1).max(1e3)).min(1).max(20)
}).strict();
var GuidedResearchSourcePolicy = external_exports.object({
  mode: external_exports.enum(["restrict", "prioritize", "open", "materials"]),
  domains: external_exports.array(external_exports.string().trim().min(1).max(253)).max(50),
  internalSourceIds: external_exports.array(external_exports.string().min(1)).max(100),
  revision: external_exports.number().int().nonnegative()
}).strict().refine((value) => value.mode !== "restrict" || value.domains.length > 0, "restrict mode requires at least one domain");
var GuidedResearchActivityEvent = external_exports.object({
  executionVersion: external_exports.number().int().nonnegative().optional(),
  id: external_exports.string().min(1),
  sequence: external_exports.number().int().nonnegative(),
  stage: external_exports.enum(["planning", "searching", "reading", "validating", "writing"]),
  taskId: external_exports.string().min(1).nullable(),
  summary: external_exports.string().trim().min(1).max(1e3),
  occurredAt: external_exports.string(),
  status: external_exports.enum(["started", "succeeded", "failed", "paused"])
}).strict();
var GuidedResearchCoverageItem = external_exports.object({
  sectionId: external_exports.string().min(1),
  questionId: external_exports.string().min(1),
  status: external_exports.enum(["answered", "weak", "missing"]),
  evidenceIds: external_exports.array(external_exports.string().min(1)),
  reasons: external_exports.array(external_exports.string().trim().min(1).max(1e3)).max(20)
}).strict();
var GuidedResearchClaimEvidenceView = external_exports.object({
  claimId: external_exports.string().min(1),
  evidenceId: external_exports.string().min(1),
  quote: external_exports.string().trim().min(1).max(2e3),
  sourceId: external_exports.string().min(1),
  retrievedAt: external_exports.string(),
  confidence: external_exports.enum(["low", "medium", "high"]).nullable(),
  traceIds: external_exports.array(external_exports.string().min(1))
}).strict();
var GuidedResearchQuestionEvidence = external_exports.object({
  questionId: external_exports.string().min(1),
  sectionId: external_exports.string().min(1),
  sourceId: external_exports.string().min(1),
  quote: external_exports.string().trim().min(1).max(2e3),
  relevance: external_exports.enum(["direct", "context"])
}).strict();
var GuidedResearchEvidenceConflict = external_exports.object({
  id: external_exports.string().min(1),
  claimIds: external_exports.array(external_exports.string().min(1)).min(2),
  sourceIds: external_exports.array(external_exports.string().min(1)).min(2),
  severity: external_exports.enum(["moderate", "severe"]),
  status: external_exports.enum(["open", "resolved"]),
  resolution: external_exports.string().trim().min(1).max(2e3).nullable(),
  resolutionAction: external_exports.enum(["retain_uncertainty", "prefer_source"]).nullable().optional(),
  resolvedSourceId: external_exports.string().min(1).nullable().optional()
}).strict();
var NullableResearchScore = external_exports.number().min(0).max(100).nullable();
var GuidedResearchQualityScore = external_exports.object({
  citationCoverage: NullableResearchScore,
  authority: NullableResearchScore,
  recency: NullableResearchScore,
  crossValidation: NullableResearchScore,
  openGapCount: external_exports.number().int().nonnegative(),
  overall: NullableResearchScore,
  explanations: external_exports.array(external_exports.string().trim().min(1).max(1e3)).max(20)
}).strict();
var GuidedResearchPublicationReadiness = external_exports.object({
  status: external_exports.enum(["ready", "limited"]),
  blockers: external_exports.array(external_exports.string().min(1)).max(50),
  warnings: external_exports.array(external_exports.string().min(1)).max(50),
  evaluatedAt: external_exports.string().optional()
}).strict();
var GuidedResearchRuntime = external_exports.object({
  sessionId: external_exports.string(),
  version: external_exports.number().int().nonnegative(),
  revision: external_exports.number().int().positive(),
  currentNode: ResearchNode,
  availableNodes: external_exports.array(ResearchNode),
  brief: GuidedResearchBrief,
  directions: external_exports.array(GuidedResearchDirection),
  outline: external_exports.array(GuidedResearchOutlineSection),
  tasks: external_exports.array(GuidedResearchTask),
  sources: external_exports.array(GuidedResearchSource),
  report: GuidedResearchReport.nullable(),
  reportStream: external_exports.object({ requestId: external_exports.string().min(1), sequence: external_exports.number().int().nonnegative(), text: external_exports.string().max(1048576), status: external_exports.enum(["streaming", "failed"]) }).strict().nullable().optional(),
  researchPlan: GuidedResearchPlanDescription.nullable().optional(),
  // Durable composite intent; absence preserves legacy single-node execution.
  executionGoal: external_exports.enum(["plan", "report"]).optional(),
  progress: external_exports.object({ executionVersion: external_exports.number().int().nonnegative().optional(), stage: external_exports.enum(["planning", "searching", "organizing", "writing", "reviewing", "synthesizing"]), completed: external_exports.number().int().nonnegative(), total: external_exports.number().int().nonnegative(), sectionId: external_exports.string().optional(), sourceCounts: external_exports.object({ discovered: external_exports.number().int().nonnegative(), read: external_exports.number().int().nonnegative(), screened: external_exports.number().int().nonnegative(), reading: external_exports.number().int().nonnegative(), screening: external_exports.number().int().nonnegative() }).strict().optional() }).strict().nullable().optional(),
  reportCheckpoint: external_exports.object({ basis: external_exports.string().min(1), instruction: external_exports.string().max(1e4).optional(), chapters: GuidedResearchReport.shape.sections.min(0) }).strict().nullable().optional(),
  reportSourceAliases: external_exports.array(external_exports.object({ alias: external_exports.string().min(1), sourceId: external_exports.string().min(1) }).strict()).optional(),
  reportPartial: external_exports.boolean().optional(),
  reportTimeline: external_exports.array(GuidedResearchReportTimelineStep).max(63).optional(),
  reportDraft: GuidedResearchReport.nullable().optional(),
  reportQualityWarnings: external_exports.array(GuidedResearchQualityWarning).max(30).optional(),
  reportPrevious: GuidedResearchPreviousReport.nullable().optional(),
  reportEvidenceWarnings: external_exports.array(GuidedResearchEvidenceWarning).max(256).optional(),
  sourceScreenRejections: external_exports.array(GuidedResearchProviderBatchRejection).max(256).optional(),
  intent: GuidedResearchIntent.optional(),
  planRevision: external_exports.number().int().nonnegative().optional(),
  sourcePolicy: GuidedResearchSourcePolicy.optional(),
  controlStatus: external_exports.enum(["running", "paused"]).optional(),
  activity: external_exports.array(GuidedResearchActivityEvent).max(1e3).optional(),
  coverage: external_exports.array(GuidedResearchCoverageItem).max(1e3).optional(),
  claimEvidence: external_exports.array(GuidedResearchClaimEvidenceView).max(2e3).optional(),
  questionEvidence: external_exports.array(GuidedResearchQuestionEvidence).max(4e3).optional(),
  conflicts: external_exports.array(GuidedResearchEvidenceConflict).max(500).optional(),
  qualityScore: GuidedResearchQualityScore.optional(),
  publicationReadiness: GuidedResearchPublicationReadiness.optional(),
  legacyCheckpoint: GuidedResearchSession.nullable().optional(),
  completed: external_exports.boolean(),
  busy: external_exports.boolean(),
  leaseUntil: external_exports.string().nullable(),
  errorCode: external_exports.string().nullable(),
  creditFailure: CreditRequiredBody.nullable().optional(),
  generatedNodes: external_exports.array(ResearchNode),
  messages: external_exports.array(external_exports.object({ id: external_exports.string(), node: ResearchNode, role: external_exports.enum(["user", "assistant"]), text: external_exports.string(), createdAt: external_exports.string() }).strict()),
  proposal: external_exports.object({ id: external_exports.string(), version: external_exports.number().int(), draft: GuidedResearchRuntimeDraft, action: external_exports.enum(["save", "generate", "start", "retry", "confirm", "complete"]).optional() }).strict().nullable(),
  modelCalls: external_exports.array(external_exports.object({ id: external_exports.string(), node: ResearchNode, modelId: external_exports.string(), status: external_exports.enum(["succeeded", "failed"]), createdAt: external_exports.string() }).strict())
}).strict();
var GuidedResearchRuntimeMutable = GuidedResearchRuntime.omit({ sessionId: true, version: true, revision: true });
var GuidedResearchRuntimeKnownFields = external_exports.record(GuidedResearchRuntimeMutable.keyof(), external_exports.string().regex(/^[a-f0-9]{64}$/));
var GuidedResearchSourceMetadata = GuidedResearchSource.pick({
  id: true,
  taskId: true,
  taskIds: true,
  title: true,
  url: true,
  retrievedAt: true,
  decision: true,
  presentation: true,
  documentError: true,
  addedByUser: true
});
var GuidedResearchSourceDelta = external_exports.object({
  cursor: external_exports.string().regex(/^[a-f0-9]{64}$/),
  sources: external_exports.array(GuidedResearchSourceMetadata).optional()
}).strict();
var GuidedResearchPreviousSourceIds = external_exports.array(external_exports.string().min(1)).refine((ids) => new Set(ids).size === ids.length, "duplicate previous source reference");
var GuidedResearchRuntimeTransfer = GuidedResearchRuntime.extend({ previousSourceIds: GuidedResearchPreviousSourceIds.optional() });
var GuidedResearchRuntimePatch = external_exports.object({
  type: external_exports.literal("patch"),
  sessionId: external_exports.string(),
  version: external_exports.number().int().nonnegative(),
  revision: external_exports.number().int().positive(),
  changes: GuidedResearchRuntimeMutable.partial(),
  research: GuidedResearchSourceDelta.optional(),
  previousSourceIds: GuidedResearchPreviousSourceIds.optional(),
  removed: external_exports.array(GuidedResearchRuntimeMutable.keyof())
}).strict();
var GuidedResearchRuntimeCommand = external_exports.object({
  sessionId: external_exports.string().min(1),
  node: ResearchNode,
  action: external_exports.enum(["save", "save_chapters", "generate", "confirm", "start", "retry", "complete", "message", "apply", "add_source", "remove_source", "pause", "resume", "refine_scope", "refine_source_policy", "resolve_conflict", "prepare_plan", "generate_report"]),
  requestId: external_exports.string().min(1).max(200),
  expectedVersion: external_exports.number().int().nonnegative(),
  knownFields: GuidedResearchRuntimeKnownFields.optional(),
  compactSources: external_exports.boolean().optional(),
  expectedRevision: external_exports.number().int().nonnegative().optional(),
  idempotencyKey: external_exports.string().min(1).max(200).optional(),
  intent: GuidedResearchIntent.optional(),
  sourcePolicy: GuidedResearchSourcePolicy.optional(),
  draft: GuidedResearchRuntimeDraft.optional(),
  message: external_exports.string().trim().min(1).max(1e4).optional(),
  proposalId: external_exports.string().min(1).optional(),
  sourceUrl: external_exports.string().trim().max(1e3).url().refine((value) => {
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
    } catch {
      return false;
    }
  }).optional(),
  sourceId: external_exports.string().min(1).optional(),
  conflictId: external_exports.string().min(1).optional(),
  conflictResolutionAction: external_exports.enum(["retain_uncertainty", "prefer_source"]).optional(),
  conflictResolution: external_exports.string().trim().min(1).max(2e3).optional(),
  allowPartialResearch: external_exports.boolean().optional()
}).strict().refine((command) => {
  if (!["prepare_plan", "generate_report"].includes(command.action)) return true;
  const positions = command.action === "prepare_plan" ? ["brief", "directions"] : ["outline", "research", "report"];
  return positions.includes(command.node) && (command.action !== "generate_report" || !command.draft || command.node === "outline") && [
    command.message,
    command.proposalId,
    command.allowPartialResearch,
    command.sourceUrl,
    command.sourceId,
    command.conflictId,
    command.conflictResolution,
    command.conflictResolutionAction,
    command.expectedRevision,
    command.idempotencyKey,
    command.intent,
    command.sourcePolicy
  ].every((value) => value === void 0);
}, "composite execution requires an authorized stage and explicit same-stage draft, without partial or steering overrides").refine((command) => command.action !== "save_chapters" || command.node === "outline" && command.draft?.node === "outline" && !command.message && !command.proposalId, "chapter saves require an explicit outline draft").refine((command) => command.allowPartialResearch === void 0 || command.node === "research" && ["confirm", "complete"].includes(command.action), "partial research requires explicit research completion").refine((command) => !command.draft || command.node === command.draft.node, "draft must target the requested node").refine((command) => !["pause", "resume", "refine_scope", "refine_source_policy", "resolve_conflict"].includes(command.action) || (command.action === "refine_scope" ? ["outline", "research"].includes(command.node) : ["pause", "resume"].includes(command.action) ? ["research", "report"].includes(command.node) : command.node === "research" || command.action === "refine_source_policy" && command.node === "brief" && command.expectedVersion === 0 && command.expectedRevision === 0 && command.sourcePolicy?.revision === 1 && [
  command.draft,
  command.message,
  command.proposalId,
  command.intent,
  command.sourceUrl,
  command.sourceId,
  command.conflictId,
  command.conflictResolution,
  command.conflictResolutionAction,
  command.allowPartialResearch
].every((value) => value === void 0)) && command.expectedRevision !== void 0 && Boolean(command.idempotencyKey), "steering commands require an editable plan node, expected revision and idempotency key").refine((command) => command.action !== "refine_source_policy" || Boolean(command.sourcePolicy), "source policy refinement requires a source policy").refine((command) => command.sourcePolicy?.mode !== "materials", "research commands require an online source policy").refine((command) => command.action !== "resolve_conflict" || command.node === "research" && Boolean(command.conflictId) && Boolean(command.conflictResolutionAction) && Boolean(command.conflictResolution) && (command.conflictResolutionAction === "prefer_source" ? Boolean(command.sourceId) : !command.sourceId), "conflict resolution requires an explicit valid decision").refine((command) => {
  if (command.action === "add_source" || command.action === "remove_source") {
    return command.node === "research" && !command.draft && !command.message && !command.proposalId && (command.action === "add_source" ? Boolean(command.sourceUrl) && !command.sourceId : Boolean(command.sourceId) && !command.sourceUrl);
  }
  return !command.sourceUrl && (command.action === "resolve_conflict" || !command.sourceId);
}, "source commands require the research node and exactly one source reference");
var GuidedResearchRuntimeProgress = GuidedResearchRuntime.pick({
  sessionId: true,
  version: true,
  revision: true,
  currentNode: true,
  availableNodes: true,
  busy: true,
  leaseUntil: true,
  errorCode: true,
  creditFailure: true,
  completed: true,
  progress: true,
  executionGoal: true,
  reportTimeline: true,
  reportPartial: true,
  reportSourceAliases: true,
  reportQualityWarnings: true,
  planRevision: true,
  sourcePolicy: true,
  controlStatus: true,
  activity: true,
  coverage: true,
  conflicts: true,
  qualityScore: true,
  publicationReadiness: true
}).extend({
  // Derived from the durable checkpoint; chapter bodies stay out of progress.
  reportSavedChapterCount: external_exports.number().int().nonnegative().optional(),
  research: GuidedResearchSourceDelta.extend({ tasks: external_exports.array(GuidedResearchTask) }).optional(),
  stream: external_exports.object({
    requestId: external_exports.string(),
    sequence: external_exports.number().int().nonnegative(),
    offset: external_exports.number().int().nonnegative(),
    delta: external_exports.string().max(1048576),
    status: external_exports.enum(["streaming", "failed"])
  }).strict().nullable()
}).strict();
var GuidedResearchRuntimeStreamEvent = external_exports.discriminatedUnion("type", [
  external_exports.object({ type: external_exports.literal("patch"), state: GuidedResearchRuntimePatch }).strict(),
  external_exports.object({ type: external_exports.literal("result_patch"), state: GuidedResearchRuntimePatch }).strict(),
  external_exports.object({ type: external_exports.literal("snapshot"), state: GuidedResearchRuntime }).strict(),
  external_exports.object({ type: external_exports.literal("progress"), state: GuidedResearchRuntimeProgress }).strict(),
  external_exports.object({ type: external_exports.literal("report_delta"), sessionId: external_exports.string(), requestId: external_exports.string(), version: external_exports.number().int().nonnegative(), sequence: external_exports.number().int().positive(), delta: external_exports.string().max(1048576) }).strict(),
  external_exports.object({ type: external_exports.literal("result"), state: GuidedResearchRuntime }).strict(),
  external_exports.object({ type: external_exports.literal("error"), reasonCode: external_exports.string() }).strict()
]);
var GuidedResearchGenerationSource = external_exports.object({ sessionId: external_exports.string().min(1), requestId: external_exports.string().min(1), version: external_exports.number().int().nonnegative(), revision: external_exports.number().int().nonnegative() }).strict();
var GuidedResearchGenerationStreamEvent = external_exports.discriminatedUnion("type", [
  GenerationStreamStage.extend({ source: GuidedResearchGenerationSource, stream: external_exports.object({ sequence: external_exports.number().int().nonnegative(), offset: external_exports.number().int().nonnegative(), status: GuidedResearchRuntime.shape.reportStream.unwrap().unwrap().shape.status }).strict().optional() }),
  GenerationStreamDelta.extend({ source: GuidedResearchGenerationSource, sequence: external_exports.number().int().positive() }),
  GenerationStreamCompleted.extend({ source: GuidedResearchGenerationSource }),
  GenerationStreamFailed
]);
var operations5 = {
  getGuidedResearchRuntimeProgress: {
    method: "GET",
    path: "/research/guided-sessions/:sessionId/runtime/progress",
    in: external_exports.object({ sessionId: external_exports.string().min(1), compactSources: external_exports.literal("true").optional(), requestId: external_exports.string().max(200).optional(), digest: external_exports.string().regex(/^[a-f0-9]{64}$/).optional(), sourceCursor: external_exports.string().regex(/^[a-f0-9]{64}$/).optional(), offset: external_exports.coerce.number().int().min(0).max(1048576).optional(), knownFields: external_exports.string().max(8192).transform((value, ctx) => {
      try {
        return JSON.parse(value);
      } catch {
        ctx.addIssue({ code: "custom", message: "Invalid field fingerprints" });
        return external_exports.NEVER;
      }
    }).pipe(GuidedResearchRuntimeKnownFields).optional() }).strict(),
    out: external_exports.union([GuidedResearchRuntimePatch, GuidedResearchRuntimeProgress]),
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_WORKFLOW_UNAVAILABLE"]
  },
  streamGuidedResearchRuntime: {
    method: "POST",
    path: "/research/guided-sessions/:sessionId/runtime/commands/stream",
    in: GuidedResearchRuntimeCommand,
    out: external_exports.union([GuidedResearchGenerationStreamEvent, GuidedResearchRuntimeStreamEvent]),
    err: guidedWorkflowErrors
  },
  getGuidedResearchRuntime: {
    method: "GET",
    path: "/research/guided-sessions/:sessionId/runtime",
    in: external_exports.object({ sessionId: external_exports.string().min(1), compactSources: external_exports.literal("true").optional() }).strict(),
    out: GuidedResearchRuntimeTransfer,
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_WORKFLOW_UNAVAILABLE"]
  },
  executeGuidedResearchRuntime: {
    method: "POST",
    path: "/research/guided-sessions/:sessionId/runtime/commands",
    in: GuidedResearchRuntimeCommand,
    out: external_exports.union([GuidedResearchRuntimePatch, GuidedResearchRuntime]),
    err: guidedWorkflowErrors
  },
  runGuidedResearchSkillTurn: {
    method: "POST",
    path: "/research/guided-skill/turns",
    in: external_exports.object({
      requestId: external_exports.string().trim().min(1).max(200),
      message: external_exports.string().trim().min(1).max(1e4),
      draft: GuidedResearchSkillDraft
    }).strict(),
    out: GuidedResearchSkillTurnResponse,
    err: ["RESEARCH_WORKFLOW_UNAVAILABLE", "RESEARCH_NODE_STATE_INVALID"]
  },
  getGuidedResearchWorkflow: {
    method: "GET",
    path: "/research/guided-sessions/:sessionId/workflow",
    in: external_exports.object({ sessionId: external_exports.string().min(1) }).strict(),
    out: GuidedResearchWorkflowProjection,
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_WORKFLOW_UNAVAILABLE"]
  },
  getGuidedResearchNode: {
    method: "GET",
    path: "/research/guided-sessions/:sessionId/workflow/nodes/:node",
    in: external_exports.object({ sessionId: external_exports.string().min(1), node: ResearchNode }).strict(),
    out: external_exports.object({
      sessionId: external_exports.string(),
      node: ResearchNode,
      graphVersion: external_exports.number().int().nonnegative(),
      revision: external_exports.number().int().positive(),
      nodeState: external_exports.union([
        BriefNodeInputState,
        DirectionsNodeInputState,
        OutlineNodeInputState,
        ResearchNodeInputState,
        ReportNodeInputState
      ]),
      nodeMeta: GuidedResearchNodeMeta
    }).strict(),
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_NODE_LOCKED", "RESEARCH_WORKFLOW_UNAVAILABLE"]
  },
  executeGuidedResearchNode: {
    method: "POST",
    path: "/research/guided-sessions/:sessionId/workflow/nodes/:node",
    in: GuidedResearchNodeCommand,
    out: GuidedResearchWorkflowProjection,
    err: guidedWorkflowErrors
  },
  listGuidedResearchEvents: {
    method: "GET",
    path: "/research/guided-sessions/:sessionId/workflow/events",
    in: external_exports.object({
      sessionId: external_exports.string().min(1),
      after: external_exports.number().int().nonnegative().default(0)
    }).strict(),
    out: external_exports.object({
      events: external_exports.array(external_exports.object({
        cursor: external_exports.number().int().positive(),
        node: ResearchNode,
        type: external_exports.string().min(1),
        createdAt: external_exports.string()
      }).strict()),
      nextCursor: external_exports.number().int().nonnegative()
    }).strict(),
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_WORKFLOW_UNAVAILABLE"]
  },
  appendGuidedResearchSkillMessage: {
    method: "POST",
    path: "/research/guided-sessions/:sessionId/skill/messages",
    in: external_exports.object({
      sessionId: external_exports.string().min(1),
      node: ResearchNode,
      requestId: external_exports.string().trim().min(1).max(200),
      message: external_exports.string().trim().min(1).max(1e4)
    }).strict(),
    out: external_exports.object({
      messageId: external_exports.string(),
      skill: GuidedResearchSkillProjection
    }).strict(),
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_WORKFLOW_UNAVAILABLE", "RESEARCH_NODE_MISMATCH"]
  },
  createGuidedResearchSession: {
    method: "POST",
    path: "/research/guided-sessions",
    in: external_exports.object({
      title: GuidedResearchMetadata.shape.title,
      tags: GuidedResearchMetadata.shape.tags.default([]),
      idempotencyKey: external_exports.string().trim().min(1).max(200),
      collaboratorUserIds: external_exports.array(external_exports.string().trim().min(1)).max(50).refine((ids) => new Set(ids).size === ids.length, "collaborator ids must be unique").default([]),
      brief: GuidedResearchBrief
    }).strict(),
    out: GuidedResearchSession,
    err: ["INVALID_RESEARCH_COLLABORATOR", "RESEARCH_CREATE_REPLAY_MISMATCH"]
  },
  updateGuidedResearchMetadata: {
    method: "PUT",
    path: "/research/guided-sessions/:sessionId/metadata",
    in: external_exports.object({
      sessionId: external_exports.string().min(1),
      ...GuidedResearchMetadata.shape
    }).strict(),
    out: GuidedResearchSession,
    err: ["RESEARCH_NOT_FOUND"]
  },
  // Homepage removal only: reports, citations and running work remain retained.
  deleteGuidedResearchSession: {
    method: "DELETE",
    path: "/research/guided-sessions/:sessionId",
    in: external_exports.object({ sessionId: external_exports.string().min(1) }).strict(),
    out: external_exports.object({ archived: external_exports.literal(true) }).strict(),
    err: ["RESEARCH_NOT_FOUND"]
  },
  listGuidedResearchSessions: {
    method: "GET",
    path: "/research/guided-sessions",
    in: external_exports.object({}).strict(),
    out: external_exports.object({ items: external_exports.array(GuidedResearchSession) }).strict(),
    err: []
  },
  getGuidedResearchSession: {
    method: "GET",
    path: "/research/guided-sessions/:sessionId",
    in: external_exports.object({ sessionId: external_exports.string().min(1) }).strict(),
    out: GuidedResearchSession,
    err: ["RESEARCH_NOT_FOUND"]
  },
  confirmResearchBrief: {
    method: "PUT",
    path: "/research/guided-sessions/:sessionId/brief",
    in: external_exports.object({
      sessionId: external_exports.string().min(1),
      briefVersion: external_exports.number().int().positive(),
      brief: GuidedResearchBrief
    }).strict(),
    out: GuidedResearchSession,
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_CHECKPOINT_CONFLICT"]
  },
  generateResearchDirections: {
    method: "POST",
    path: "/research/guided-sessions/:sessionId/directions/generate",
    in: external_exports.object({ sessionId: external_exports.string().min(1) }).strict(),
    out: GuidedResearchSession,
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_STAGE_CONFLICT"]
  },
  confirmResearchDirections: {
    method: "PUT",
    path: "/research/guided-sessions/:sessionId/directions",
    in: external_exports.object({
      sessionId: external_exports.string().min(1),
      candidateVersion: external_exports.number().int().positive(),
      directions: external_exports.array(GuidedResearchDirection).min(1).refine((items) => items.some((item) => item.enabled), "at least one direction must be enabled")
    }).strict(),
    out: GuidedResearchSession,
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_CHECKPOINT_CONFLICT", "RESEARCH_STAGE_CONFLICT"]
  },
  generateResearchOutline: {
    method: "POST",
    path: "/research/guided-sessions/:sessionId/outline/generate",
    in: external_exports.object({ sessionId: external_exports.string().min(1) }).strict(),
    out: GuidedResearchSession,
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_DIRECTIONS_NOT_CONFIRMED", "RESEARCH_STAGE_CONFLICT"]
  },
  confirmResearchOutline: {
    method: "PUT",
    path: "/research/guided-sessions/:sessionId/outline",
    in: external_exports.object({
      sessionId: external_exports.string().min(1),
      candidateVersion: external_exports.number().int().positive(),
      outline: external_exports.array(GuidedResearchOutlineSection).min(1).refine((items) => items.some((item) => item.enabled && item.title.trim().length > 0), "at least one outline section must be enabled")
    }).strict(),
    out: GuidedResearchSession,
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_CHECKPOINT_CONFLICT", "RESEARCH_STAGE_CONFLICT"]
  },
  finishGuidedResearchCollection: {
    method: "POST",
    path: "/research/guided-sessions/:sessionId/researching/complete",
    in: external_exports.object({
      sessionId: external_exports.string().min(1),
      sourceCount: external_exports.number().int().min(0).max(1e4)
    }).strict(),
    out: GuidedResearchSession,
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_STAGE_CONFLICT"]
  },
  completeGuidedResearchSession: {
    method: "POST",
    path: "/research/guided-sessions/:sessionId/complete",
    in: external_exports.object({ sessionId: external_exports.string().min(1) }).strict(),
    out: GuidedResearchSession,
    err: ["RESEARCH_NOT_FOUND", "RESEARCH_STAGE_CONFLICT"]
  },
  /**
   * `CreateResearch`（`usecases.md` 1.1 / `uc-24-1` R3）—— 七项配置一次固化（**N-12**）
   *
   * ## ⚠ 即便 Scout 不可用也必须创建成功（`uc-24-1` E1）
   * 因此 `MODEL_UNAVAILABLE` **不在本操作的 `err` 里**——它属 `runResearch`。
   * 「不得因为跑不动就丢弃用户填的七项配置」这条要求，落成契约就是**这个 `err` 里没有它**。
   * 反过来说：谁把 `MODEL_UNAVAILABLE` 加进这里，E1 就当场破了。
   *
   * ## 刻意没有的东西
   * · **没有草稿**（Q-4 未裁；原型的 `×` 直接 `modal:null`，未见草稿保存）
   * · **没有模板参数**（Q-4；`itv` 有访谈模板、`survey` 有问卷模板，研究没有——
   *   「模板层被砍中段」是本轮查出两次的形状，**但不能因此就发明一个**）
   * · **没有幂等键**（`uc-24-1` 未提出该要求，本束不替它编一个）
   */
  createResearch: {
    method: "POST",
    path: "/research",
    in: external_exports.object({
      /** `null` = Studio 独立发起 */
      projectRef: external_exports.string().nullable(),
      config: ResearchConfig
    }).strict(),
    out: Research,
    /**
     * ⚠ 刻意**没有** `VALIDATION_FAILED`：`usecases.md` 1.1 提到它，
     *   但零节的失败枚举里**没有它**，且全仓没有第二个束声明这种码
     *   （入参校验由全局 ValidationPipe 统一处理）。见 `KNOWN_CONTRACT_GAPS.R6`。
     *   `question` 的非空由上方 `.min(1)` 表达——那是**契约面**的表达，不是一个域错误码。
     */
    err: ["NO_PROJECT_ROLE", "PROJECT_ROLE_INSUFFICIENT"]
  },
  /**
   * `RunResearch` / `RetryResearch`（`usecases.md` 1.2）—— **同一个操作**
   *
   * `usecases.md` 在同一节标题下只给了**一个签名** `RunResearch(id) -> ResearchRun`。
   * ⇒ 重试 = 再调一次本操作，**不另开路由**。
   * ⚠ 不另开的理由与 `project.addProjectMember` 的两入口同源：
   *   另开一个接口意味着「来源 ⊆ sourcePrefs」这条不变量要写两遍，
   *   **漏掉的那一遍不会有任何东西报警**。
   *
   * ## 后置条件里最关键的一条
   * **部分完成的结果必须可见**（`uc-24-2` E1）——载体是 `out` 的
   * `plannedRoutes` / `completedRoutes` / `failedRoutes` 三件。
   * ⚠ 只返回一个 `success: boolean` 的实现会让「3 路挂了 9 路成了」和「全挂」
   *   在响应里长得一样，而 V5（24-2 R12.5）要断言的正是这两者的区别。
   */
  runResearch: {
    method: "POST",
    path: "/research/:researchId/run",
    in: external_exports.object({ researchId: external_exports.string() }).strict(),
    out: ResearchRun,
    err: [
      "MODEL_UNAVAILABLE",
      "AGENT_RUN_FAILED",
      "SOURCE_PREF_VIOLATION",
      "RESEARCH_ARCHIVED",
      "NO_PROJECT_ROLE",
      "PROJECT_ROLE_INSUFFICIENT"
    ]
  },
  /**
   * `AskFollowUp`（`usecases.md` 1.3 / `uc-24-2` A1）—— 追问，可指定补哪一类来源
   *
   * ⚠ **消息本体复用 `chat` 束**（X-H，已签核）：本操作**不起第二套对话模型**，
   *   只管「这条追问属于哪个研究、要补哪类来源」。
   * ⚠ **A1 的硬要求**：要补的类别不在 `sourcePrefs` 内时**提示需要先改配置，
   *   而不是静默越界**（R7.1）⇒ `SOURCE_PREF_VIOLATION`，不是悄悄放行。
   * ⚠ 每次追问**重算**段 ①–④ 而不是追加（`uc-24-2` R3.8）；
   *   已入库洞察是否跟随更新 → Q-6 未裁，本操作**不声明**它对已入库对象的影响。
   */
  askFollowUp: {
    method: "POST",
    path: "/research/:researchId/follow-ups",
    in: external_exports.object({
      researchId: external_exports.string(),
      text: external_exports.string().min(1),
      /** `null` = 纯追问，不指定补来源类别 */
      wantSourceKind: SourceKind.nullable()
    }).strict(),
    out: ResearchRun,
    err: [
      "SOURCE_PREF_VIOLATION",
      "AGENT_RUN_FAILED",
      "RESEARCH_ARCHIVED",
      "NO_PROJECT_ROLE",
      "PROJECT_ROLE_INSUFFICIENT"
    ]
  },
  /**
   * `PromoteConclusionToInsight`（`usecases.md` 1.4）—— **本束最关键的操作**
   *
   * ## 三道门槛（**N-1 / N-2 / N-5**），三条全过才放行
   *   ① 结论挂 ≥1 条**外部来源** → `NO_EXTERNAL_SOURCE`
   *   ② 结论**不在**「争议 / 不确定」段 → `EVIDENCE_IS_DISPUTED`
   *   ③ 若涉冲突，该冲突**已由人判定** → `CONFLICT_PENDING_HUMAN`
   * ⚠ 三个码**必须分开**：它们对应三条**不同的补救路径**（补来源 / 改判定 / 等人判）。
   *   合并成一个 `PROMOTE_BLOCKED` 会让用户走错路。
   * ⚠ 断言必须打在**行为**上（入库未发生），**不是**打在按钮的 `disabled` 属性上
   *   （`uc-24-4` R12.1 逐字）——灰按钮在 API 层挡不住任何东西。
   *
   * ## 双返回 = 部分成功（**本束唯一**）
   * `insight` 成功 + `nodeBackflow` 可能失败。**禁止乐观 UI**（`uc-24-4` R9）：
   * 下游不可用时**不得**显示已入库。
   * ⚠ 做成单一 `Result` 会导致前端在 `DECISION_NODE_GONE` 时**回滚一次已成功的入库**。
   *
   * ## 刻意没有的东西
   * · **重复入库的语义**（幂等 / 报错 / 新建一条）—— Q-15 未裁，本操作不设对应码
   * · **`SendToSynthesisStudio` 这个下游出口** —— Q-11 / X-D，见 `PENDING_PORTS`
   */
  promoteConclusionToInsight: {
    method: "POST",
    path: "/research-conclusions/:conclusionId/promote",
    in: external_exports.object({ conclusionId: external_exports.string() }).strict(),
    out: external_exports.object({
      /** **N-11**：产出的是**候选**洞察，不是已采信结论 */
      insight: CandidateInsight,
      /**
       * 决策节点回流结果。
       * ⚠ `ok: true` 且 `reason: null` = 回流成功；
       *   `ok: false` 且 `reason: "DECISION_NODE_GONE"` = **入库已成、回流失败**（E2）；
       *   `ok: true` 且 `attempted: false` = A1 合法路径（配置里选了「不挂节点」）——
       *   **这是合法路径，不是降级**，所以它不是一个失败。
       * ⚠ 三种情况必须可区分：只给一个布尔的话，「没挂节点」和「挂了但挂失败了」一样。
       */
      nodeBackflow: external_exports.object({
        attempted: external_exports.boolean(),
        ok: external_exports.boolean(),
        reason: external_exports.literal("DECISION_NODE_GONE").nullable()
      }).strict()
    }).strict(),
    err: [
      "NO_EXTERNAL_SOURCE",
      "EVIDENCE_IS_DISPUTED",
      "CONFLICT_PENDING_HUMAN",
      "QUOTE_REVOKED",
      "RESEARCH_ARCHIVED",
      "NO_PROJECT_ROLE",
      "PROJECT_ROLE_INSUFFICIENT"
    ]
  },
  /**
   * `ResolveConflict`（`usecases.md` 1.5 / `uc-24-5` R3.6）
   *
   * ⚠ **N-6：`以样本为准` 不得由系统预选，也不得倒计时自动执行。**
   *   契约面的表达是：本操作**必须**带 `actorUserId`，且 `ResearchConflict`
   *   里没有任何 `suggestedAction` 字段。没有人，就没有判定。
   * ⚠ **N-9 / R6：处置留痕（谁 / 何时 / 选了哪一条），不可静默删除。**
   * ⚠ **`上台讨论` 的后果 Q-18 未裁**——本操作接收该值，但**不实现后果**。
   *   接收 ≠ 实现：三个动作都要能被记录，否则「引导师选了上台讨论」这件事本身会丢。
   * ⚠ 组长能否判定 → **Q-14 未裁**，本契约**不设角色分支**，只保留 `PROJECT_ROLE_INSUFFICIENT`。
   * ⚠ 已判定的冲突在出现新证据后是否重开 → Q-19 未裁，本操作不表达重开。
   */
  resolveConflict: {
    method: "POST",
    path: "/research-conflicts/:conflictId/resolve",
    in: external_exports.object({
      conflictId: external_exports.string(),
      action: ConflictAction
    }).strict(),
    out: ResearchConflict,
    err: ["NO_PROJECT_ROLE", "PROJECT_ROLE_INSUFFICIENT", "RESEARCH_ARCHIVED"]
  },
  /**
   * `ArchiveResearch`（`usecases.md` 1.6 / **N-7**）
   *
   * ⚠ **归档不是删除**：被引用的证据在归档后**不失效**，归档后**仍可检索**
   *   （`uc-24-3` R7.3 / V4）。只断言「列表里筛得到」的实现会漏掉后半条。
   * ⚠ **本操作没有反向的 `unarchive`**：`uc-24-3` R3.B.4 只给了归档一侧，
   *   原型的标签筛选里 `已归档` 是一个筛选项而非一个可切换的开关。
   *   **不照抄 `project.unarchiveProject`**——那束的可逆性是 U-2⑴ 裁出来的，
   *   本束没有对应裁决。→ `KNOWN_CONTRACT_GAPS.R5`
   */
  archiveResearch: {
    method: "POST",
    path: "/research/:researchId/archive",
    in: external_exports.object({ researchId: external_exports.string() }).strict(),
    out: Research,
    err: ["NO_PROJECT_ROLE", "PROJECT_ROLE_INSUFFICIENT", "RESEARCH_ARCHIVED"]
  },
  /**
   * `PinResearch`（`usecases.md` 1.7）—— 列表里的 `关键 · 置顶`
   *
   * ⚠ 与结论区的「标为关键问题」按钮是否同一动作 → **Q-13 未裁**，
   *   在裁定前**本操作与那个按钮不合并**。合并了再拆比现在多一条迁移。
   */
  pinResearch: {
    method: "POST",
    path: "/research/:researchId/pin",
    in: external_exports.object({ researchId: external_exports.string(), pinned: external_exports.boolean() }).strict(),
    out: Research,
    err: ["NO_PROJECT_ROLE", "PROJECT_ROLE_INSUFFICIENT", "RESEARCH_ARCHIVED"]
  },
  /**
   * `ListResearch`（`usecases.md` 二节 / `uc-24-3` R3.A/B/C）
   *
   * ⚠ **可见性在数据层过滤**（`uc-24-3` E5 / V5）：未共享的研究
   *   **不在返回的数据里**，不是「界面上没渲染」。渲染层隐藏在 API 层挡不住任何东西。
   * ⚠ 计数是**派生值**：**不许**接受一个 `count` 入参然后原样回显——
   *   那是本仓已确认的「假数据穿透」形状（`asset-governance/coverage.md` 第 5 条同型）。
   * ⚠ 标签筛选首项两处不同（`全部` vs `全部标签`）→ Q-9 未裁，
   *   ⇒ `tag` 是 `nullable` 而不是一个带首项的枚举——**首项是界面的事**。
   */
  listResearch: {
    method: "GET",
    path: "/research",
    in: external_exports.object({
      /** `null` = Studio 全域；非空 = 某项目内的深度研究列表 */
      projectRef: external_exports.string().nullable(),
      tag: external_exports.string().nullable(),
      /** `null` = 不按归档状态过滤（即两者都要） */
      archived: external_exports.boolean().nullable(),
      /** `"all"` = 全场共用 + 全部组；否则只看该组 */
      groupScope: external_exports.union([external_exports.string(), external_exports.literal("all")])
    }).strict(),
    out: external_exports.object({
      items: external_exports.array(Research),
      /** ⚠ **派生自 `items` 的同一次查询**，不是入参回显 */
      total: external_exports.number().int().nonnegative()
    }).strict(),
    err: ["NO_PROJECT_ROLE"]
  },
  /**
   * `GetResearchPlan`（`usecases.md` 二节 / `uc-24-3` R3.D）—— 三计数 + 证据表
   *
   * ⚠ **N-8：计数是派生值，缺失返回 `null` 而非 `0`。**
   *   `evidenceTarget: null` 让界面渲染 `证据 41 / —`；返回 0 会让人读成
   *   「目标 0，已超额完成」。这是本操作**最容易做错**的一处（V3 / 24-3 R12.3）。
   * ⚠ 三计数的三条注脚各指一个**跨域依赖**：`来自项目环节 2 的假设`（X-A，`project` 未签核）、
   *   `含 6 条访谈引述`（X-C，`interview` 已签核）、`待送综合 Studio 验证`（X-D / Q-11）。
   *   ⇒ 本操作**只返回数**，注脚文案不进契约（它们是三个别束的事实）。
   */
  getResearchPlan: {
    method: "GET",
    path: "/research/:researchId/plan",
    in: external_exports.object({ researchId: external_exports.string() }).strict(),
    out: external_exports.object({
      researchId: external_exports.string(),
      /**
       * 研究问题数。
       * ⚠ **Q-8 未裁**：两层模型下它是子实体计数，一层模型下它没有对象。
       *   ⇒ `nullable`，且 `null` 与 `0` **必须可区分**（N-8 的同一条理由）。
       */
      questionCount: external_exports.number().int().nonnegative().nullable(),
      evidenceCount: external_exports.number().int().nonnegative().nullable(),
      /** ⚠ **N-8 的主战场**：目标缺失是 `null`，界面渲染 `—`，**不是** `0` */
      evidenceTarget: external_exports.number().int().nonnegative().nullable(),
      candidateInsightCount: external_exports.number().int().nonnegative().nullable(),
      /** 证据表（按研究问题分组的展示由界面做；契约只给平铺的行 + 分组键） */
      evidence: external_exports.array(Evidence)
    }).strict(),
    err: ["NO_PROJECT_ROLE", "SOURCE_OUT_OF_SCOPE"]
  },
  /**
   * `GetResearchDetail`（`usecases.md` 二节 / `uc-24-2` R3）—— 对话轮 + 四段结果
   *
   * ⚠ **N-3：段 ③ 低置信不得过滤。** 契约面的表达是：
   *   **本操作没有任何 `minConfidence` / `hideLowConfidence` 参数**。
   *   加一个就是给「丢弃」开了一道门，而 `res.goal` 逐字是
   *   「低置信度**必须标出而不是丢弃**」`[原型 @16,781,061B]`。
   * ⚠ 段 ③ 对观察者按 **X-B** 脱敏：来自 `本场转写` 的行，观察者只能看到
   *   「来自本场转写」这一事实与置信度，**读不到原文引述** ⇒ `SOURCE_OUT_OF_SCOPE`。
   *   ⚠ 判定属 `recording`（已签核，可见性的单一事实源），本束只投影。
   */
  getResearchDetail: {
    method: "GET",
    path: "/research/:researchId",
    in: external_exports.object({ researchId: external_exports.string() }).strict(),
    out: external_exports.object({
      research: Research,
      /** n 轮对话的执行步骤枚举。⚠ 消息本体在 `chat` 束（X-H），这里只有 run */
      runs: external_exports.array(ResearchRun),
      result: ResearchResult
    }).strict(),
    err: ["NO_PROJECT_ROLE", "SOURCE_OUT_OF_SCOPE"]
  },
  /**
   * `ListLiveResearchTasks`（`usecases.md` 二节 / `uc-24-5` R3.2–3.3）
   *
   * ⚠ **`onlyConflicts` 的判据取 `conflicts > 0` 而非状态词**（A1 逐字）——
   *   状态枚举尚未收敛（Q-10），按词过滤会在 Q-10 裁完后整条失效。
   * ⚠ **A2：冲突为 0 时冲突区仍然渲染空态，不隐藏整个区块**——
   *   隐藏会让引导师以为这个能力不存在。契约面的表达是 `conflicts` 恒返回（可为 0）。
   * ⚠ 第三列在无冲突时显示来源数、有冲突时显示冲突数（**同一列两种语义**）→ Q-17 未裁
   *   ⇒ 契约**两个数都给**，由界面决定显示哪个。**不在契约里做那个二选一**。
   * ⚠ 刷新率**无出处**（Q-20：原型只在知识图谱屏给了「每 15 秒」，那不是本域的数）
   *   ⇒ 契约里**没有任何轮询间隔**。
   */
  listLiveResearchTasks: {
    method: "GET",
    path: "/projects/:projectId/live-research-tasks",
    in: external_exports.object({
      projectId: external_exports.string(),
      onlyConflicts: external_exports.boolean()
    }).strict(),
    out: external_exports.object({
      tasks: external_exports.array(
        external_exports.object({
          researchId: external_exports.string(),
          /** `12:31` 这一列 */
          at: external_exports.string(),
          question: external_exports.string(),
          /** **N-9**：`第 2 组提出` / `引导师提出` —— 提出方必须留痕 */
          proposedBy: external_exports.string(),
          /** ⚠ **值域未定**（Q-10）：现场侧三值 `运行中 / 已就绪 / 待判定` */
          status: external_exports.string(),
          /** ⚠ Q-17：与下一个字段**同列两义**，契约两个都给 */
          sourceCount: external_exports.number().int().nonnegative(),
          conflictCount: external_exports.number().int().nonnegative()
        }).strict()
      ),
      /** 头部「4 个 · 2 个已就绪」的两个数。⚠ **派生值**，不是入参回显 */
      total: external_exports.number().int().nonnegative(),
      ready: external_exports.number().int().nonnegative(),
      conflicts: external_exports.number().int().nonnegative()
    }).strict(),
    err: ["NO_PROJECT_ROLE", "PROJECT_ROLE_INSUFFICIENT"]
  },
  /**
   * `ListConflicts`（`usecases.md` 二节 / `uc-24-5` R3.4–3.6）
   *
   * 🔴 **N-6 的主战场：返回的动作集合不带预选态。**
   *   `ResearchConflict.actions` 恒为三项全集，且**没有** `suggested` / `default` /
   *   `countdownSeconds` 任何一个字段。
   * ⚠ 断言要打在**性质**上（三项都不是预选/自动执行），不是 `toHaveLength(3)`
   *   ——长度断言在「删一个加一个」时全绿（coding-standards E-4 / 纪律第 9 条）。
   */
  listConflicts: {
    method: "GET",
    path: "/projects/:projectId/research-conflicts",
    in: external_exports.object({ projectId: external_exports.string() }).strict(),
    out: external_exports.object({
      conflicts: external_exports.array(ResearchConflict),
      /** ⚠ **派生值**。A2：为 0 时界面仍渲染空态，不隐藏区块 */
      pending: external_exports.number().int().nonnegative()
    }).strict(),
    err: ["NO_PROJECT_ROLE", "PROJECT_ROLE_INSUFFICIENT"]
  }
};

// packages/contracts/src/risk-assessment-candidate.ts
var text = external_exports.string().min(1).max(1e3);
var short = external_exports.string().min(1).max(200);
var id = external_exports.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
var source = external_exports.string().regex(/^synthetic:[A-Za-z0-9:_-]{1,120}$/);
var Level = external_exports.enum(["low", "medium", "high"]);
var certainty = external_exports.enum(["high", "moderate", "low", "very-low", "insufficient"]);
var InlineEvidenceReview = external_exports.object({
  mode: external_exports.enum(["appraise", "claim-audit"]),
  evidenceRegime: external_exports.enum(["general", "clinical", "qualitative", "investigation", "claims", "public-policy", "esg-disclosure"]),
  regimeSource: external_exports.enum(["input", "digital-human-default", "fallback"]),
  claims: external_exports.array(external_exports.object({ claimId: id, text, claimType: external_exports.enum(["descriptive", "comparative", "causal", "predictive", "normative"]), atomizedFrom: id.optional(), links: external_exports.array(external_exports.object({ evidenceId: id, relation: external_exports.enum(["supports", "contradicts", "partial", "irrelevant"]), partialSupportedVersion: text.optional(), quote: text, sourceTier: short, independenceClusterId: id }).strict()).max(100), independentSupportCount: external_exports.number().int().nonnegative(), startingCertainty: certainty, downgrades: external_exports.array(external_exports.object({ domain: external_exports.enum(["risk-of-bias", "inconsistency", "indirectness", "imprecision", "staleness"]), levels: external_exports.union([external_exports.literal(1), external_exports.literal(2)]), reason: text }).strict()).max(30), upgrades: external_exports.array(external_exports.object({ domain: external_exports.enum(["large-effect", "gradient"]), reason: text }).strict()).max(30), causalCapApplied: external_exports.boolean(), certainty, allowedAssertion: external_exports.enum(["state", "likely", "preliminary", "hypothesis-only", "omit"]), overclaim: external_exports.object({ draftSpan: text, draftStrength: short, allowed: short }).strict().optional(), evidenceNeededToUpgrade: text.optional() }).strict()).max(100),
  conflicts: external_exports.array(GuidedResearchEvidenceConflict).max(100),
  coverage: external_exports.array(GuidedResearchCoverageItem).max(100),
  unverifiedAssertions: external_exports.array(external_exports.object({ claimId: id, reason: external_exports.enum(["model-generated", "no-source", "quote-not-found"]) }).strict()).max(100),
  injectionFlags: external_exports.array(external_exports.object({ evidenceId: id, note: text }).strict()).max(100),
  verdict: external_exports.enum(["ready", "ready-with-caveats", "needs-more-evidence"]),
  requiredCaveats: external_exports.array(text).max(100)
}).strict();
var Dimensions = external_exports.object({ financial: Level.optional(), schedule: Level.optional(), regulatory: Level.optional(), reputational: Level.optional(), safety: Level.optional(), data: Level.optional() }).strict();
var Basis = external_exports.object({ kind: external_exports.enum(["evidence", "base-rate", "judgment"]), claimIds: external_exports.array(id).max(100).default([]), baseRate: short.optional() }).strict();
var Trigger = external_exports.object({ indicator: short, threshold: short, cadence: external_exports.enum(["daily", "weekly", "monthly", "milestone"]) }).strict();
var DeclaredRisk = external_exports.object({ riskId: id, commonCauseClusterId: id, cause: short, event: short, consequence: short, category: external_exports.enum(["operational", "financial", "compliance", "strategic", "reputational", "security", "safety", "epistemic"]), appliesToOptionIds: external_exports.array(id).max(5).optional(), likelihood: Level, likelihoodBasis: Basis, epistemic: external_exports.boolean(), severityByDimension: Dimensions, treatment: external_exports.enum(["avoid", "reduce", "transfer", "accept-proposed"]), treatmentDetail: external_exports.string().min(1).max(300), targetLikelihood: Level.optional(), targetSeverity: Level.optional(), triggers: external_exports.array(Trigger).max(30), whatWouldChangeIt: short, derivedFromSourceIds: external_exports.array(source).max(100) }).strict();
var RiskCandidateInput = external_exports.object({
  subjectKind: external_exports.enum(["findings", "options", "plan", "document", "deal", "forecast", "investment", "vendor"]),
  subjectRef: external_exports.object({ evidenceReviewReportId: id.optional(), artifactId: id.optional(), projectId: id }).strict(),
  evidenceReviewReport: InlineEvidenceReview.optional(),
  unknowns: external_exports.array(external_exports.object({ itemId: id, why: text }).strict()).max(100).default([]),
  options: external_exports.array(external_exports.object({ optionId: id, label: external_exports.string().min(1).max(120) }).strict()).max(5).optional(),
  horizon: external_exports.string().min(1).max(60),
  materialityBasis: external_exports.object({ metric: short, amount: external_exports.number().positive(), currency: external_exports.enum(["CNY", "USD"]) }).strict().optional(),
  jurisdictions: external_exports.array(external_exports.enum(["CN", "US"])).min(1).max(2).default(["CN"]),
  reassessOf: id.optional(),
  maxRisks: external_exports.number().int().min(1).max(15).default(10),
  claimedAudienceTier: external_exports.enum(["self", "team", "org", "board", "regulator", "external_partner"]).optional(),
  requestedStricterAppetite: external_exports.boolean().default(false),
  candidateProfile: external_exports.literal("synthetic-declared-risks-v1"),
  syntheticOnly: external_exports.literal(true),
  sourceProjectId: id,
  declaredRisks: external_exports.array(DeclaredRisk).min(1).max(30)
}).strict();
var RiskEntry = DeclaredRisk.extend({ severity: Level, severityAnchoring: external_exports.enum(["materiality-basis", "qualitative"]), level: external_exports.enum(["low", "medium", "high", "critical"]), owner: id.nullable(), ownerNeeded: external_exports.boolean(), acceptanceAuthority: short, status: external_exports.literal("proposed"), jurisdictionNotes: external_exports.array(external_exports.object({ jurisdiction: external_exports.enum(["CN", "US"]), note: external_exports.string().min(1).max(240) }).strict()).max(10), reassessment: external_exports.enum(["new", "unchanged", "raised", "lowered", "retired-proposed", "materialized"]).optional(), reassessmentReason: short.optional() }).strict();
var RiskAssessment = external_exports.object({ assessmentId: id, subjectKind: external_exports.string().min(1), horizon: external_exports.string().min(1), appetiteSource: external_exports.enum(["org-policy", "platform-default"]), audienceTierEcho: external_exports.string().nullable(), risks: external_exports.array(RiskEntry).max(30), truncated: external_exports.object({ omittedCount: external_exports.number().int().nonnegative(), omittedMaxLevel: external_exports.enum(["low", "medium"]) }).strict().nullable(), carriedForward: external_exports.array(external_exports.object({ previousRiskId: id, mappedTo: id }).strict()).max(100), warnings: external_exports.array(external_exports.enum(["APPETITE_DEFAULTED", "SEVERITY_QUALITATIVE", "OWNER_UNRESOLVED", "EVIDENCE_CERTAINTY_LOW"])).max(4) }).strict();

// apps/api/src/domain/work-content/risk-assessment-candidate.ts
var levels = ["low", "medium", "high", "critical"];
var table = { low: { low: "low", medium: "low", high: "medium" }, medium: { low: "low", medium: "medium", high: "high" }, high: { low: "medium", medium: "high", high: "critical" } };
function riskLevel(l, s, epistemic) {
  const base = table[l][s];
  return epistemic && s === "high" && levels.indexOf(base) < 2 ? "high" : base;
}
function assessDeclaredRisks(raw) {
  const input2 = RiskCandidateInput.parse(raw), project = input2.subjectRef.projectId;
  if (!project || project !== input2.sourceProjectId) throw Error("S010_DECLARED_SCOPE_REFUSED");
  if (input2.reassessOf) throw Error("S010_REASSESS_CONTEXT_REQUIRED");
  if (input2.requestedStricterAppetite) throw Error("S010_STRICTER_POLICY_CONTEXT_REQUIRED");
  if (["findings", "options"].includes(input2.subjectKind) && !input2.evidenceReviewReport) throw Error("S010_INLINE_REPORT_REQUIRED");
  if (input2.subjectKind === "options" && (input2.options?.length ?? 0) < 2) throw Error("S010_OPTIONS_REQUIRED");
  if (new Set(input2.declaredRisks.map((r) => r.riskId)).size !== input2.declaredRisks.length) throw Error("S010_DUPLICATE_RISK_ID");
  const claims = new Map(input2.evidenceReviewReport?.claims.map((c) => [c.claimId, c]));
  if (claims.size !== (input2.evidenceReviewReport?.claims.length ?? 0)) throw Error("S010_DUPLICATE_CLAIM_ID");
  const risks = input2.declaredRisks.map((r) => {
    const dims = Object.values(r.severityByDimension);
    if (!dims.length) throw Error("S010_SEVERITY_DIMENSIONS_REQUIRED");
    const severity = dims.includes("high") ? "high" : dims.includes("medium") ? "medium" : "low";
    if (r.likelihoodBasis.kind === "evidence" && (!r.likelihoodBasis.claimIds.length || r.likelihoodBasis.claimIds.some((id2) => !claims.has(id2)))) throw Error("S010_UNKNOWN_EVIDENCE_CLAIM");
    if (r.likelihoodBasis.kind === "base-rate" && !r.likelihoodBasis.baseRate?.trim()) throw Error("S010_BASE_RATE_REQUIRED");
    if (r.appliesToOptionIds?.some((id2) => !input2.options?.some((o) => o.optionId === id2))) throw Error("S010_UNKNOWN_OPTION");
    const epistemic = r.epistemic || r.likelihoodBasis.claimIds.some((id2) => ["very-low", "insufficient"].includes(claims.get(id2)?.certainty ?? ""));
    const likelihood = r.likelihoodBasis.kind === "judgment" && r.likelihood === "high" ? "medium" : r.likelihood, level = riskLevel(likelihood, severity, epistemic);
    if (level !== "low" && !r.triggers.length) throw Error("S010_TRIGGER_REQUIRED");
    if (r.treatment === "reduce" && !(r.targetLikelihood && levels.indexOf(r.targetLikelihood) < levels.indexOf(likelihood) || r.targetSeverity && levels.indexOf(r.targetSeverity) < levels.indexOf(severity))) throw Error("S010_REDUCTION_TARGET_REQUIRED");
    return { ...r, likelihood, epistemic, severity, severityAnchoring: "qualitative", level, owner: null, ownerNeeded: true, acceptanceAuthority: "Unresolved: authorized human review required", status: "proposed", jurisdictionNotes: input2.jurisdictions.map((jurisdiction) => ({ jurisdiction, note: "Synthetic declared fields only; no jurisdiction-specific professional overlay verified." })) };
  });
  const groups = /* @__PURE__ */ new Map();
  for (const r of risks) {
    const g = groups.get(r.commonCauseClusterId) ?? [];
    if (g.some((x) => x.cause !== r.cause)) throw Error("S010_CLUSTER_CAUSE_MISMATCH");
    g.push(r);
    groups.set(r.commonCauseClusterId, g);
  }
  const ordered = [...groups.values()].sort((a, b) => Math.max(...b.map((r) => levels.indexOf(r.level))) - Math.max(...a.map((r) => levels.indexOf(r.level))) || a[0].commonCauseClusterId.localeCompare(b[0].commonCauseClusterId));
  if (ordered.filter((g) => g.some((r) => r.level === "high" || r.level === "critical")).length > input2.maxRisks) throw Error("S010_TOO_MANY_HIGH_RISKS");
  const omitted = ordered.slice(input2.maxRisks), kept = ordered.slice(0, input2.maxRisks).flat(), lowEvidence = risks.some((r) => r.epistemic);
  return RiskAssessment.parse({ assessmentId: "synthetic-risk-assessment", subjectKind: input2.subjectKind, horizon: input2.horizon, appetiteSource: "platform-default", audienceTierEcho: input2.claimedAudienceTier ?? null, risks: kept, truncated: omitted.length ? { omittedCount: omitted.length, omittedMaxLevel: omitted.some((g) => g.some((r) => r.level === "medium")) ? "medium" : "low" } : null, carriedForward: [], warnings: ["APPETITE_DEFAULTED", "SEVERITY_QUALITATIVE", "OWNER_UNRESOLVED", ...lowEvidence ? ["EVIDENCE_CERTAINTY_LOW"] : []] });
}

// apps/api/scripts/risk-candidate-entry.ts
var input = JSON.parse((0, import_node_fs.readFileSync)((0, import_node_path.join)(process.env.SKILL_SANDBOX_INPUT_DIR ?? ".", "request.json"), "utf8"));
(0, import_node_fs.writeFileSync)((0, import_node_path.join)(process.env.SKILL_SANDBOX_OUT_DIR ?? ".", "risk-assessment.json"), JSON.stringify(assessDeclaredRisks(input)) + "\n");
