import {
  DEFAULT_LINKS_API_ORIGIN,
  LINK_MIN_LIFE_SECONDS,
  LINK_TYPE_SPECS,
  LinkError,
  createLink,
  deleteLink,
  openLinkRecord,
  parseLink
} from "./chunk-N3VA72MA.js";
import {
  external_exports
} from "./chunk-DPEB6NTC.js";
import {
  blake3
} from "./chunk-GKF5TURW.js";
import {
  ed25519
} from "./chunk-CW7E22B3.js";
import {
  keccak_256
} from "./chunk-P5WEZCQP.js";
import {
  sha256 as sha2562
} from "./chunk-ZCNPPHH7.js";
import {
  sha256
} from "./chunk-TG5UCNGZ.js";
import {
  isSessionExpiredError
} from "./chunk-FDB6BESK.js";
import {
  ProfileManager
} from "./chunk-THXHYZYF.js";
import {
  CLIError,
  storageRejection
} from "./chunk-XTT4UTGB.js";
import {
  ExitCode,
  PROFILE_COMMIT_LOCK_TIMEOUT_MS,
  recordRegistryFallbackWarning
} from "./chunk-3RSXBCGK.js";

// ../share-sdk/dist/artifact.js
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var external_exports2 = {};
__export(external_exports2, {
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
var util;
(function(util22) {
  util22.assertEqual = (_) => {
  };
  function assertIs(_arg) {
  }
  util22.assertIs = assertIs;
  function assertNever(_x) {
    throw new Error();
  }
  util22.assertNever = assertNever;
  util22.arrayToEnum = (items) => {
    const obj = {};
    for (const item of items) {
      obj[item] = item;
    }
    return obj;
  };
  util22.getValidEnumValues = (obj) => {
    const validKeys = util22.objectKeys(obj).filter((k) => typeof obj[obj[k]] !== "number");
    const filtered = {};
    for (const k of validKeys) {
      filtered[k] = obj[k];
    }
    return util22.objectValues(filtered);
  };
  util22.objectValues = (obj) => {
    return util22.objectKeys(obj).map(function(e) {
      return obj[e];
    });
  };
  util22.objectKeys = typeof Object.keys === "function" ? (obj) => Object.keys(obj) : (object3) => {
    const keys = [];
    for (const key in object3) {
      if (Object.prototype.hasOwnProperty.call(object3, key)) {
        keys.push(key);
      }
    }
    return keys;
  };
  util22.find = (arr, checker) => {
    for (const item of arr) {
      if (checker(item))
        return item;
    }
    return void 0;
  };
  util22.isInteger = typeof Number.isInteger === "function" ? (val) => Number.isInteger(val) : (val) => typeof val === "number" && Number.isFinite(val) && Math.floor(val) === val;
  function joinValues(array, separator = " | ") {
    return array.map((val) => typeof val === "string" ? `'${val}'` : val).join(separator);
  }
  util22.joinValues = joinValues;
  util22.jsonStringifyReplacer = (_, value) => {
    if (typeof value === "bigint") {
      return value.toString();
    }
    return value;
  };
})(util || (util = {}));
var objectUtil;
(function(objectUtil22) {
  objectUtil22.mergeShapes = (first, second) => {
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
var overrideErrorMap = en_default;
function setErrorMap(map) {
  overrideErrorMap = map;
}
function getErrorMap() {
  return overrideErrorMap;
}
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
var errorUtil;
(function(errorUtil22) {
  errorUtil22.errToObj = (message) => typeof message === "string" ? { message } : message || {};
  errorUtil22.toString = (message) => typeof message === "string" ? message : message?.message;
})(errorUtil || (errorUtil = {}));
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
  const { errorMap: errorMap22, invalid_type_error, required_error, description } = params;
  if (errorMap22 && (invalid_type_error || required_error)) {
    throw new Error(`Can't use "invalid_type_error" or "required_error" in conjunction with custom error map.`);
  }
  if (errorMap22)
    return { errorMap: errorMap22, description };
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
    const base6422 = header.replace(/-/g, "+").replace(/_/g, "/").padEnd(header.length + (4 - header.length % 4) % 4, "=");
    const decoded = JSON.parse(atob(base6422));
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
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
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
function createZodEnum(values, params) {
  return new ZodEnum({
    values,
    typeName: ZodFirstPartyTypeKind.ZodEnum,
    ...processCreateParams(params)
  });
}
var ZodEnum = class _ZodEnum extends ZodType {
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
        const base23 = this._def.schema._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (!isValid(base23))
          return INVALID;
        const result = effect.transform(base23.value, checkCtx);
        if (result instanceof Promise) {
          throw new Error(`Asynchronous transform encountered during synchronous parse operation. Use .parseAsync instead.`);
        }
        return { status: status.value, value: result };
      } else {
        return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((base23) => {
          if (!isValid(base23))
            return INVALID;
          return Promise.resolve(effect.transform(base23.value, checkCtx)).then((result) => ({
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
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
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
  _parse(input) {
    const result = this._def.innerType._parse(input);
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
(function(ZodFirstPartyTypeKind22) {
  ZodFirstPartyTypeKind22["ZodString"] = "ZodString";
  ZodFirstPartyTypeKind22["ZodNumber"] = "ZodNumber";
  ZodFirstPartyTypeKind22["ZodNaN"] = "ZodNaN";
  ZodFirstPartyTypeKind22["ZodBigInt"] = "ZodBigInt";
  ZodFirstPartyTypeKind22["ZodBoolean"] = "ZodBoolean";
  ZodFirstPartyTypeKind22["ZodDate"] = "ZodDate";
  ZodFirstPartyTypeKind22["ZodSymbol"] = "ZodSymbol";
  ZodFirstPartyTypeKind22["ZodUndefined"] = "ZodUndefined";
  ZodFirstPartyTypeKind22["ZodNull"] = "ZodNull";
  ZodFirstPartyTypeKind22["ZodAny"] = "ZodAny";
  ZodFirstPartyTypeKind22["ZodUnknown"] = "ZodUnknown";
  ZodFirstPartyTypeKind22["ZodNever"] = "ZodNever";
  ZodFirstPartyTypeKind22["ZodVoid"] = "ZodVoid";
  ZodFirstPartyTypeKind22["ZodArray"] = "ZodArray";
  ZodFirstPartyTypeKind22["ZodObject"] = "ZodObject";
  ZodFirstPartyTypeKind22["ZodUnion"] = "ZodUnion";
  ZodFirstPartyTypeKind22["ZodDiscriminatedUnion"] = "ZodDiscriminatedUnion";
  ZodFirstPartyTypeKind22["ZodIntersection"] = "ZodIntersection";
  ZodFirstPartyTypeKind22["ZodTuple"] = "ZodTuple";
  ZodFirstPartyTypeKind22["ZodRecord"] = "ZodRecord";
  ZodFirstPartyTypeKind22["ZodMap"] = "ZodMap";
  ZodFirstPartyTypeKind22["ZodSet"] = "ZodSet";
  ZodFirstPartyTypeKind22["ZodFunction"] = "ZodFunction";
  ZodFirstPartyTypeKind22["ZodLazy"] = "ZodLazy";
  ZodFirstPartyTypeKind22["ZodLiteral"] = "ZodLiteral";
  ZodFirstPartyTypeKind22["ZodEnum"] = "ZodEnum";
  ZodFirstPartyTypeKind22["ZodEffects"] = "ZodEffects";
  ZodFirstPartyTypeKind22["ZodNativeEnum"] = "ZodNativeEnum";
  ZodFirstPartyTypeKind22["ZodOptional"] = "ZodOptional";
  ZodFirstPartyTypeKind22["ZodNullable"] = "ZodNullable";
  ZodFirstPartyTypeKind22["ZodDefault"] = "ZodDefault";
  ZodFirstPartyTypeKind22["ZodCatch"] = "ZodCatch";
  ZodFirstPartyTypeKind22["ZodPromise"] = "ZodPromise";
  ZodFirstPartyTypeKind22["ZodBranded"] = "ZodBranded";
  ZodFirstPartyTypeKind22["ZodPipeline"] = "ZodPipeline";
  ZodFirstPartyTypeKind22["ZodReadonly"] = "ZodReadonly";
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
var empty = new Uint8Array(0);
function equals(aa, bb) {
  if (aa === bb) {
    return true;
  }
  if (aa.byteLength !== bb.byteLength) {
    return false;
  }
  for (let ii = 0; ii < aa.byteLength; ii++) {
    if (aa[ii] !== bb[ii]) {
      return false;
    }
  }
  return true;
}
function coerce2(o) {
  if (o instanceof Uint8Array && o.constructor.name === "Uint8Array") {
    return o;
  }
  if (o instanceof ArrayBuffer) {
    return new Uint8Array(o);
  }
  if (ArrayBuffer.isView(o)) {
    return new Uint8Array(o.buffer, o.byteOffset, o.byteLength);
  }
  throw new Error("Unknown type, must be binary type");
}
function base(ALPHABET, name) {
  if (ALPHABET.length >= 255) {
    throw new TypeError("Alphabet too long");
  }
  var BASE_MAP = new Uint8Array(256);
  for (var j = 0; j < BASE_MAP.length; j++) {
    BASE_MAP[j] = 255;
  }
  for (var i = 0; i < ALPHABET.length; i++) {
    var x = ALPHABET.charAt(i);
    var xc = x.charCodeAt(0);
    if (BASE_MAP[xc] !== 255) {
      throw new TypeError(x + " is ambiguous");
    }
    BASE_MAP[xc] = i;
  }
  var BASE = ALPHABET.length;
  var LEADER = ALPHABET.charAt(0);
  var FACTOR = Math.log(BASE) / Math.log(256);
  var iFACTOR = Math.log(256) / Math.log(BASE);
  function encode33(source) {
    if (source instanceof Uint8Array)
      ;
    else if (ArrayBuffer.isView(source)) {
      source = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    } else if (Array.isArray(source)) {
      source = Uint8Array.from(source);
    }
    if (!(source instanceof Uint8Array)) {
      throw new TypeError("Expected Uint8Array");
    }
    if (source.length === 0) {
      return "";
    }
    var zeroes = 0;
    var length23 = 0;
    var pbegin = 0;
    var pend = source.length;
    while (pbegin !== pend && source[pbegin] === 0) {
      pbegin++;
      zeroes++;
    }
    var size = (pend - pbegin) * iFACTOR + 1 >>> 0;
    var b58 = new Uint8Array(size);
    while (pbegin !== pend) {
      var carry = source[pbegin];
      var i2 = 0;
      for (var it1 = size - 1; (carry !== 0 || i2 < length23) && it1 !== -1; it1--, i2++) {
        carry += 256 * b58[it1] >>> 0;
        b58[it1] = carry % BASE >>> 0;
        carry = carry / BASE >>> 0;
      }
      if (carry !== 0) {
        throw new Error("Non-zero carry");
      }
      length23 = i2;
      pbegin++;
    }
    var it2 = size - length23;
    while (it2 !== size && b58[it2] === 0) {
      it2++;
    }
    var str = LEADER.repeat(zeroes);
    for (; it2 < size; ++it2) {
      str += ALPHABET.charAt(b58[it2]);
    }
    return str;
  }
  function decodeUnsafe(source) {
    if (typeof source !== "string") {
      throw new TypeError("Expected String");
    }
    if (source.length === 0) {
      return new Uint8Array();
    }
    var psz = 0;
    if (source[psz] === " ") {
      return;
    }
    var zeroes = 0;
    var length23 = 0;
    while (source[psz] === LEADER) {
      zeroes++;
      psz++;
    }
    var size = (source.length - psz) * FACTOR + 1 >>> 0;
    var b256 = new Uint8Array(size);
    while (source[psz]) {
      var carry = BASE_MAP[source.charCodeAt(psz)];
      if (carry === 255) {
        return;
      }
      var i2 = 0;
      for (var it3 = size - 1; (carry !== 0 || i2 < length23) && it3 !== -1; it3--, i2++) {
        carry += BASE * b256[it3] >>> 0;
        b256[it3] = carry % 256 >>> 0;
        carry = carry / 256 >>> 0;
      }
      if (carry !== 0) {
        throw new Error("Non-zero carry");
      }
      length23 = i2;
      psz++;
    }
    if (source[psz] === " ") {
      return;
    }
    var it4 = size - length23;
    while (it4 !== size && b256[it4] === 0) {
      it4++;
    }
    var vch = new Uint8Array(zeroes + (size - it4));
    var j2 = zeroes;
    while (it4 !== size) {
      vch[j2++] = b256[it4++];
    }
    return vch;
  }
  function decode53(string) {
    var buffer = decodeUnsafe(string);
    if (buffer) {
      return buffer;
    }
    throw new Error(`Non-${name} character`);
  }
  return {
    encode: encode33,
    decodeUnsafe,
    decode: decode53
  };
}
var src = base;
var _brrp__multiformats_scope_baseX = src;
var base_x_default = _brrp__multiformats_scope_baseX;
var Encoder = class {
  name;
  prefix;
  baseEncode;
  constructor(name, prefix, baseEncode) {
    this.name = name;
    this.prefix = prefix;
    this.baseEncode = baseEncode;
  }
  encode(bytes) {
    if (bytes instanceof Uint8Array) {
      return `${this.prefix}${this.baseEncode(bytes)}`;
    } else {
      throw Error("Unknown type, must be binary type");
    }
  }
};
var Decoder = class {
  name;
  prefix;
  baseDecode;
  prefixCodePoint;
  constructor(name, prefix, baseDecode) {
    this.name = name;
    this.prefix = prefix;
    const prefixCodePoint = prefix.codePointAt(0);
    if (prefixCodePoint === void 0) {
      throw new Error("Invalid prefix character");
    }
    this.prefixCodePoint = prefixCodePoint;
    this.baseDecode = baseDecode;
  }
  decode(text) {
    if (typeof text === "string") {
      if (text.codePointAt(0) !== this.prefixCodePoint) {
        throw Error(`Unable to decode multibase string ${JSON.stringify(text)}, ${this.name} decoder only supports inputs prefixed with ${this.prefix}`);
      }
      return this.baseDecode(text.slice(this.prefix.length));
    } else {
      throw Error("Can only multibase decode strings");
    }
  }
  or(decoder) {
    return or(this, decoder);
  }
};
var ComposedDecoder = class {
  decoders;
  constructor(decoders) {
    this.decoders = decoders;
  }
  or(decoder) {
    return or(this, decoder);
  }
  decode(input) {
    const prefix = input[0];
    const decoder = this.decoders[prefix];
    if (decoder != null) {
      return decoder.decode(input);
    } else {
      throw RangeError(`Unable to decode multibase string ${JSON.stringify(input)}, only inputs prefixed with ${Object.keys(this.decoders)} are supported`);
    }
  }
};
function or(left, right) {
  return new ComposedDecoder({
    ...left.decoders ?? { [left.prefix]: left },
    ...right.decoders ?? { [right.prefix]: right }
  });
}
var Codec = class {
  name;
  prefix;
  baseEncode;
  baseDecode;
  encoder;
  decoder;
  constructor(name, prefix, baseEncode, baseDecode) {
    this.name = name;
    this.prefix = prefix;
    this.baseEncode = baseEncode;
    this.baseDecode = baseDecode;
    this.encoder = new Encoder(name, prefix, baseEncode);
    this.decoder = new Decoder(name, prefix, baseDecode);
  }
  encode(input) {
    return this.encoder.encode(input);
  }
  decode(input) {
    return this.decoder.decode(input);
  }
};
function from({ name, prefix, encode: encode33, decode: decode53 }) {
  return new Codec(name, prefix, encode33, decode53);
}
function baseX({ name, prefix, alphabet }) {
  const { encode: encode33, decode: decode53 } = base_x_default(alphabet, name);
  return from({
    prefix,
    name,
    encode: encode33,
    decode: (text) => coerce2(decode53(text))
  });
}
function decode(string, alphabetIdx, bitsPerChar, name) {
  let end = string.length;
  while (string[end - 1] === "=") {
    --end;
  }
  const out = new Uint8Array(end * bitsPerChar / 8 | 0);
  let bits = 0;
  let buffer = 0;
  let written = 0;
  for (let i = 0; i < end; ++i) {
    const value = alphabetIdx[string[i]];
    if (value === void 0) {
      throw new SyntaxError(`Non-${name} character`);
    }
    buffer = buffer << bitsPerChar | value;
    bits += bitsPerChar;
    if (bits >= 8) {
      bits -= 8;
      out[written++] = 255 & buffer >> bits;
    }
  }
  if (bits >= bitsPerChar || (255 & buffer << 8 - bits) !== 0) {
    throw new SyntaxError("Unexpected end of data");
  }
  return out;
}
function encode(data, alphabet, bitsPerChar) {
  const pad = alphabet[alphabet.length - 1] === "=";
  const mask = (1 << bitsPerChar) - 1;
  let out = "";
  let bits = 0;
  let buffer = 0;
  for (let i = 0; i < data.length; ++i) {
    buffer = buffer << 8 | data[i];
    bits += 8;
    while (bits > bitsPerChar) {
      bits -= bitsPerChar;
      out += alphabet[mask & buffer >> bits];
    }
  }
  if (bits !== 0) {
    out += alphabet[mask & buffer << bitsPerChar - bits];
  }
  if (pad) {
    while ((out.length * bitsPerChar & 7) !== 0) {
      out += "=";
    }
  }
  return out;
}
function createAlphabetIdx(alphabet) {
  const alphabetIdx = {};
  for (let i = 0; i < alphabet.length; ++i) {
    alphabetIdx[alphabet[i]] = i;
  }
  return alphabetIdx;
}
function rfc4648({ name, prefix, bitsPerChar, alphabet }) {
  const alphabetIdx = createAlphabetIdx(alphabet);
  return from({
    prefix,
    name,
    encode(input) {
      return encode(input, alphabet, bitsPerChar);
    },
    decode(input) {
      return decode(input, alphabetIdx, bitsPerChar, name);
    }
  });
}
var base32 = rfc4648({
  prefix: "b",
  name: "base32",
  alphabet: "abcdefghijklmnopqrstuvwxyz234567",
  bitsPerChar: 5
});
var base32upper = rfc4648({
  prefix: "B",
  name: "base32upper",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567",
  bitsPerChar: 5
});
var base32pad = rfc4648({
  prefix: "c",
  name: "base32pad",
  alphabet: "abcdefghijklmnopqrstuvwxyz234567=",
  bitsPerChar: 5
});
var base32padupper = rfc4648({
  prefix: "C",
  name: "base32padupper",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567=",
  bitsPerChar: 5
});
var base32hex = rfc4648({
  prefix: "v",
  name: "base32hex",
  alphabet: "0123456789abcdefghijklmnopqrstuv",
  bitsPerChar: 5
});
var base32hexupper = rfc4648({
  prefix: "V",
  name: "base32hexupper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUV",
  bitsPerChar: 5
});
var base32hexpad = rfc4648({
  prefix: "t",
  name: "base32hexpad",
  alphabet: "0123456789abcdefghijklmnopqrstuv=",
  bitsPerChar: 5
});
var base32hexpadupper = rfc4648({
  prefix: "T",
  name: "base32hexpadupper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUV=",
  bitsPerChar: 5
});
var base32z = rfc4648({
  prefix: "h",
  name: "base32z",
  alphabet: "ybndrfg8ejkmcpqxot1uwisza345h769",
  bitsPerChar: 5
});
var base36 = baseX({
  prefix: "k",
  name: "base36",
  alphabet: "0123456789abcdefghijklmnopqrstuvwxyz"
});
var base36upper = baseX({
  prefix: "K",
  name: "base36upper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
});
var base58btc = baseX({
  name: "base58btc",
  prefix: "z",
  alphabet: "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
});
var base58flickr = baseX({
  name: "base58flickr",
  prefix: "Z",
  alphabet: "123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ"
});
var encode_1 = encode2;
var MSB = 128;
var REST = 127;
var MSBALL = ~REST;
var INT = Math.pow(2, 31);
function encode2(num, out, offset) {
  out = out || [];
  offset = offset || 0;
  var oldOffset = offset;
  while (num >= INT) {
    out[offset++] = num & 255 | MSB;
    num /= 128;
  }
  while (num & MSBALL) {
    out[offset++] = num & 255 | MSB;
    num >>>= 7;
  }
  out[offset] = num | 0;
  encode2.bytes = offset - oldOffset + 1;
  return out;
}
var decode2 = read;
var MSB$1 = 128;
var REST$1 = 127;
function read(buf, offset) {
  var res = 0, offset = offset || 0, shift = 0, counter = offset, b, l = buf.length;
  do {
    if (counter >= l) {
      read.bytes = 0;
      throw new RangeError("Could not decode varint");
    }
    b = buf[counter++];
    res += shift < 28 ? (b & REST$1) << shift : (b & REST$1) * Math.pow(2, shift);
    shift += 7;
  } while (b >= MSB$1);
  read.bytes = counter - offset;
  return res;
}
var N1 = Math.pow(2, 7);
var N2 = Math.pow(2, 14);
var N3 = Math.pow(2, 21);
var N4 = Math.pow(2, 28);
var N5 = Math.pow(2, 35);
var N6 = Math.pow(2, 42);
var N7 = Math.pow(2, 49);
var N8 = Math.pow(2, 56);
var N9 = Math.pow(2, 63);
var length = function(value) {
  return value < N1 ? 1 : value < N2 ? 2 : value < N3 ? 3 : value < N4 ? 4 : value < N5 ? 5 : value < N6 ? 6 : value < N7 ? 7 : value < N8 ? 8 : value < N9 ? 9 : 10;
};
var varint = {
  encode: encode_1,
  decode: decode2,
  encodingLength: length
};
var _brrp_varint = varint;
var varint_default = _brrp_varint;
function decode3(data, offset = 0) {
  const code22 = varint_default.decode(data, offset);
  return [code22, varint_default.decode.bytes];
}
function encodeTo(int, target, offset = 0) {
  varint_default.encode(int, target, offset);
  return target;
}
function encodingLength(int) {
  return varint_default.encodingLength(int);
}
function create(code22, digest) {
  const size = digest.byteLength;
  const sizeOffset = encodingLength(code22);
  const digestOffset = sizeOffset + encodingLength(size);
  const bytes = new Uint8Array(digestOffset + size);
  encodeTo(code22, bytes, 0);
  encodeTo(size, bytes, sizeOffset);
  bytes.set(digest, digestOffset);
  return new Digest(code22, size, digest, bytes);
}
function decode4(multihash) {
  const bytes = coerce2(multihash);
  const [code22, sizeOffset] = decode3(bytes);
  const [size, digestOffset] = decode3(bytes.subarray(sizeOffset));
  const digest = bytes.subarray(sizeOffset + digestOffset);
  if (digest.byteLength !== size) {
    throw new Error("Incorrect length");
  }
  return new Digest(code22, size, digest, bytes);
}
function equals2(a, b) {
  if (a === b) {
    return true;
  } else {
    const data = b;
    return a.code === data.code && a.size === data.size && data.bytes instanceof Uint8Array && equals(a.bytes, data.bytes);
  }
}
var Digest = class {
  code;
  size;
  digest;
  bytes;
  /**
   * Creates a multihash digest.
   */
  constructor(code22, size, digest, bytes) {
    this.code = code22;
    this.size = size;
    this.digest = digest;
    this.bytes = bytes;
  }
};
function format(link2, base23) {
  const { bytes, version } = link2;
  switch (version) {
    case 0:
      return toStringV0(bytes, baseCache(link2), base23 ?? base58btc.encoder);
    default:
      return toStringV1(bytes, baseCache(link2), base23 ?? base32.encoder);
  }
}
var cache = /* @__PURE__ */ new WeakMap();
function baseCache(cid) {
  const baseCache23 = cache.get(cid);
  if (baseCache23 == null) {
    const baseCache32 = /* @__PURE__ */ new Map();
    cache.set(cid, baseCache32);
    return baseCache32;
  }
  return baseCache23;
}
var CID = class _CID {
  code;
  version;
  multihash;
  bytes;
  "/";
  /**
   * @param version - Version of the CID
   * @param code - Code of the codec content is encoded in, see https://github.com/multiformats/multicodec/blob/master/table.csv
   * @param multihash - (Multi)hash of the of the content.
   */
  constructor(version, code22, multihash, bytes) {
    this.code = code22;
    this.version = version;
    this.multihash = multihash;
    this.bytes = bytes;
    this["/"] = bytes;
  }
  /**
   * Signalling `cid.asCID === cid` has been replaced with `cid['/'] === cid.bytes`
   * please either use `CID.asCID(cid)` or switch to new signalling mechanism
   *
   * @deprecated
   */
  get asCID() {
    return this;
  }
  // ArrayBufferView
  get byteOffset() {
    return this.bytes.byteOffset;
  }
  // ArrayBufferView
  get byteLength() {
    return this.bytes.byteLength;
  }
  toV0() {
    switch (this.version) {
      case 0: {
        return this;
      }
      case 1: {
        const { code: code22, multihash } = this;
        if (code22 !== DAG_PB_CODE) {
          throw new Error("Cannot convert a non dag-pb CID to CIDv0");
        }
        if (multihash.code !== SHA_256_CODE) {
          throw new Error("Cannot convert non sha2-256 multihash CID to CIDv0");
        }
        return _CID.createV0(multihash);
      }
      default: {
        throw Error(`Can not convert CID version ${this.version} to version 0. This is a bug please report`);
      }
    }
  }
  toV1() {
    switch (this.version) {
      case 0: {
        const { code: code22, digest } = this.multihash;
        const multihash = create(code22, digest);
        return _CID.createV1(this.code, multihash);
      }
      case 1: {
        return this;
      }
      default: {
        throw Error(`Can not convert CID version ${this.version} to version 1. This is a bug please report`);
      }
    }
  }
  equals(other) {
    return _CID.equals(this, other);
  }
  static equals(self, other) {
    const unknown = other;
    return unknown != null && self.code === unknown.code && self.version === unknown.version && equals2(self.multihash, unknown.multihash);
  }
  toString(base23) {
    return format(this, base23);
  }
  toJSON() {
    return { "/": format(this) };
  }
  link() {
    return this;
  }
  [Symbol.toStringTag] = "CID";
  // Legacy
  [/* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom")]() {
    return `CID(${this.toString()})`;
  }
  /**
   * Takes any input `value` and returns a `CID` instance if it was
   * a `CID` otherwise returns `null`. If `value` is instanceof `CID`
   * it will return value back. If `value` is not instance of this CID
   * class, but is compatible CID it will return new instance of this
   * `CID` class. Otherwise returns null.
   *
   * This allows two different incompatible versions of CID library to
   * co-exist and interop as long as binary interface is compatible.
   */
  static asCID(input) {
    if (input == null) {
      return null;
    }
    const value = input;
    if (value instanceof _CID) {
      return value;
    } else if (value["/"] != null && value["/"] === value.bytes || value.asCID === value) {
      const { version, code: code22, multihash, bytes } = value;
      return new _CID(version, code22, multihash, bytes ?? encodeCID(version, code22, multihash.bytes));
    } else if (value[cidSymbol] === true) {
      const { version, multihash, code: code22 } = value;
      const digest = decode4(multihash);
      return _CID.create(version, code22, digest);
    } else {
      return null;
    }
  }
  /**
   * @param version - Version of the CID
   * @param code - Code of the codec content is encoded in, see https://github.com/multiformats/multicodec/blob/master/table.csv
   * @param digest - (Multi)hash of the of the content.
   */
  static create(version, code22, digest) {
    if (typeof code22 !== "number") {
      throw new Error("String codecs are no longer supported");
    }
    if (!(digest.bytes instanceof Uint8Array)) {
      throw new Error("Invalid digest");
    }
    switch (version) {
      case 0: {
        if (code22 !== DAG_PB_CODE) {
          throw new Error(`Version 0 CID must use dag-pb (code: ${DAG_PB_CODE}) block encoding`);
        } else {
          return new _CID(version, code22, digest, digest.bytes);
        }
      }
      case 1: {
        const bytes = encodeCID(version, code22, digest.bytes);
        return new _CID(version, code22, digest, bytes);
      }
      default: {
        throw new Error("Invalid version");
      }
    }
  }
  /**
   * Simplified version of `create` for CIDv0.
   */
  static createV0(digest) {
    return _CID.create(0, DAG_PB_CODE, digest);
  }
  /**
   * Simplified version of `create` for CIDv1.
   *
   * @param code - Content encoding format code.
   * @param digest - Multihash of the content.
   */
  static createV1(code22, digest) {
    return _CID.create(1, code22, digest);
  }
  /**
   * Decoded a CID from its binary representation. The byte array must contain
   * only the CID with no additional bytes.
   *
   * An error will be thrown if the bytes provided do not contain a valid
   * binary representation of a CID.
   */
  static decode(bytes) {
    const [cid, remainder] = _CID.decodeFirst(bytes);
    if (remainder.length !== 0) {
      throw new Error("Incorrect length");
    }
    return cid;
  }
  /**
   * Decoded a CID from its binary representation at the beginning of a byte
   * array.
   *
   * Returns an array with the first element containing the CID and the second
   * element containing the remainder of the original byte array. The remainder
   * will be a zero-length byte array if the provided bytes only contained a
   * binary CID representation.
   */
  static decodeFirst(bytes) {
    const specs = _CID.inspectBytes(bytes);
    const prefixSize = specs.size - specs.multihashSize;
    const multihashBytes = coerce2(bytes.subarray(prefixSize, prefixSize + specs.multihashSize));
    if (multihashBytes.byteLength !== specs.multihashSize) {
      throw new Error("Incorrect length");
    }
    const digestBytes = multihashBytes.subarray(specs.multihashSize - specs.digestSize);
    const digest = new Digest(specs.multihashCode, specs.digestSize, digestBytes, multihashBytes);
    const cid = specs.version === 0 ? _CID.createV0(digest) : _CID.createV1(specs.codec, digest);
    return [cid, bytes.subarray(specs.size)];
  }
  /**
   * Inspect the initial bytes of a CID to determine its properties.
   *
   * Involves decoding up to 4 varints. Typically this will require only 4 to 6
   * bytes but for larger multicodec code values and larger multihash digest
   * lengths these varints can be quite large. It is recommended that at least
   * 10 bytes be made available in the `initialBytes` argument for a complete
   * inspection.
   */
  static inspectBytes(initialBytes) {
    let offset = 0;
    const next = () => {
      const [i, length23] = decode3(initialBytes.subarray(offset));
      offset += length23;
      return i;
    };
    let version = next();
    let codec = DAG_PB_CODE;
    if (version === 18) {
      version = 0;
      offset = 0;
    } else {
      codec = next();
    }
    if (version !== 0 && version !== 1) {
      throw new RangeError(`Invalid CID version ${version}`);
    }
    const prefixSize = offset;
    const multihashCode = next();
    const digestSize = next();
    const size = offset + digestSize;
    const multihashSize = size - prefixSize;
    return { version, codec, multihashCode, digestSize, multihashSize, size };
  }
  /**
   * Takes cid in a string representation and creates an instance. If `base`
   * decoder is not provided will use a default from the configuration. It will
   * throw an error if encoding of the CID is not compatible with supplied (or
   * a default decoder).
   */
  static parse(source, base23) {
    const [prefix, bytes] = parseCIDtoBytes(source, base23);
    const cid = _CID.decode(bytes);
    if (cid.version === 0 && source[0] !== "Q") {
      throw Error("Version 0 CID string must not include multibase prefix");
    }
    baseCache(cid).set(prefix, source);
    return cid;
  }
};
function parseCIDtoBytes(source, base23) {
  switch (source[0]) {
    // CIDv0 is parsed differently
    case "Q": {
      const decoder = base23 ?? base58btc;
      return [
        base58btc.prefix,
        decoder.decode(`${base58btc.prefix}${source}`)
      ];
    }
    case base58btc.prefix: {
      const decoder = base23 ?? base58btc;
      return [base58btc.prefix, decoder.decode(source)];
    }
    case base32.prefix: {
      const decoder = base23 ?? base32;
      return [base32.prefix, decoder.decode(source)];
    }
    case base36.prefix: {
      const decoder = base23 ?? base36;
      return [base36.prefix, decoder.decode(source)];
    }
    default: {
      if (base23 == null) {
        throw Error("To parse non base32, base36 or base58btc encoded CID multibase decoder must be provided");
      }
      return [source[0], base23.decode(source)];
    }
  }
}
function toStringV0(bytes, cache23, base23) {
  const { prefix } = base23;
  if (prefix !== base58btc.prefix) {
    throw Error(`Cannot string encode V0 in ${base23.name} encoding`);
  }
  const cid = cache23.get(prefix);
  if (cid == null) {
    const cid2 = base23.encode(bytes).slice(1);
    cache23.set(prefix, cid2);
    return cid2;
  } else {
    return cid;
  }
}
function toStringV1(bytes, cache23, base23) {
  const { prefix } = base23;
  const cid = cache23.get(prefix);
  if (cid == null) {
    const cid2 = base23.encode(bytes);
    cache23.set(prefix, cid2);
    return cid2;
  } else {
    return cid;
  }
}
var DAG_PB_CODE = 112;
var SHA_256_CODE = 18;
function encodeCID(version, code22, multihash) {
  const codeOffset = encodingLength(version);
  const hashOffset = codeOffset + encodingLength(code22);
  const bytes = new Uint8Array(hashOffset + multihash.byteLength);
  encodeTo(version, bytes, 0);
  encodeTo(code22, bytes, codeOffset);
  bytes.set(multihash, hashOffset);
  return bytes;
}
var cidSymbol = /* @__PURE__ */ Symbol.for("@ipld/js-cid/CID");
var code = 85;
var SHA256_CODE = 18;
function isCanonicalRawCid(cidString) {
  let cid;
  try {
    cid = CID.parse(cidString);
  } catch {
    return false;
  }
  return cid.version === 1 && cid.code === code && cid.multihash.code === SHA256_CODE && // `toString` of a parsed CID gives back the string it was parsed from; a fresh CID is encoded again.
  CID.createV1(cid.code, cid.multihash).toString() === cidString;
}
var base64 = rfc4648({
  prefix: "m",
  name: "base64",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
  bitsPerChar: 6
});
var base64pad = rfc4648({
  prefix: "M",
  name: "base64pad",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",
  bitsPerChar: 6
});
var base64url = rfc4648({
  prefix: "u",
  name: "base64url",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_",
  bitsPerChar: 6
});
var base64urlpad = rfc4648({
  prefix: "U",
  name: "base64urlpad",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_=",
  bitsPerChar: 6
});
function fromBase64Url(text) {
  const bytes = base64url.baseDecode(text);
  if (base64url.baseEncode(bytes) !== text) {
    throw new TypeError("non-canonical base64url input");
  }
  return bytes;
}
function utf8Bytes(text) {
  return new TextEncoder().encode(text);
}
var ED25519_MULTICODEC_PREFIX = Uint8Array.of(237, 1);
function decodeBase64UrlOrNull(value) {
  try {
    return fromBase64Url(value);
  } catch {
    return null;
  }
}
var base64UrlString = () => external_exports2.string().refine((value) => decodeBase64UrlOrNull(value) !== null, {
  message: "expected strictly-decodable unpadded base64url"
});
function isCanonicalHttpsOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.origin === value;
}
var sessionJwkCommonFields = {
  alg: external_exports2.string().min(1).optional(),
  use: external_exports2.string().min(1).optional(),
  key_ops: external_exports2.array(external_exports2.string().min(1)).optional(),
  kid: external_exports2.string().min(1).optional(),
  ext: external_exports2.boolean().optional()
};
var okpPrivateJwkSchema = external_exports2.object({
  kty: external_exports2.literal("OKP"),
  crv: external_exports2.string().min(1),
  x: base64UrlString(),
  d: base64UrlString(),
  ...sessionJwkCommonFields
}).strict();
var ecPrivateJwkSchema = external_exports2.object({
  kty: external_exports2.literal("EC"),
  crv: external_exports2.string().min(1),
  x: base64UrlString(),
  y: base64UrlString(),
  d: base64UrlString(),
  ...sessionJwkCommonFields
}).strict();
var sessionJwkSchema = external_exports2.discriminatedUnion("kty", [
  okpPrivateJwkSchema,
  ecPrivateJwkSchema
]);
var policyTargetSchema = external_exports2.object({
  kind: external_exports2.literal("policy"),
  policyCid: external_exports2.string().min(1),
  /** Canonical policy bytes, base64url-encoded (bytes are not JSON). */
  policyBytes: base64UrlString()
}).strict();
var bearerKeyTargetSchema = external_exports2.object({
  kind: external_exports2.literal("bearerKey"),
  sessionJwk: sessionJwkSchema
}).strict();
var recipientDidTargetSchema = external_exports2.object({
  kind: external_exports2.literal("recipientDid"),
  did: external_exports2.string().regex(/^did:[a-z0-9]+:.+$/, "expected a DID")
}).strict();
var authorizationTargetSchema = external_exports2.discriminatedUnion("kind", [
  policyTargetSchema,
  bearerKeyTargetSchema,
  recipientDidTargetSchema
]);
function isCanonicalResourcePath(value) {
  if (value.length === 0) return false;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return false;
  if (/%2f|%5c|%2e/i.test(value)) return false;
  return value.split("/").every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}
function isCanonicalPathSegment(value) {
  return isCanonicalResourcePath(value) && !value.includes("/");
}
var resourceSelectorSchema = external_exports2.object({
  kind: external_exports2.union([external_exports2.literal("exact"), external_exports2.literal("prefix")]),
  path: external_exports2.string().min(1)
}).strict().superRefine((selector, ctx) => {
  const body = selector.kind === "prefix" && selector.path.endsWith("/") ? selector.path.slice(0, -1) : selector.path;
  if (!isCanonicalResourcePath(body)) {
    ctx.addIssue({
      code: external_exports2.ZodIssueCode.custom,
      path: ["path"],
      message: "expected a canonical resource path (non-empty segments, no . or .. segments, no //, no backslash, no %2f/%5c/%2e, no control chars)"
    });
  }
});
var targetSchema = external_exports2.object({
  origin: external_exports2.string().refine(isCanonicalHttpsOrigin, {
    message: "expected a canonical https origin (https://host[:port], nothing else)"
  }),
  nodeAudience: external_exports2.string().min(1),
  spaceId: external_exports2.string().refine(isCanonicalPathSegment, {
    message: "expected a single canonical path segment (spaceId joins the resource URI; separators/traversal would alias grants)"
  }),
  resource: resourceSelectorSchema
}).strict();
var displaySchema = external_exports2.object({
  senderName: external_exports2.string().optional(),
  filename: external_exports2.string().optional(),
  recipientHint: external_exports2.string().optional(),
  /**
   * Presentation preference only (viewer spec §1): may narrow, never widen;
   * capabilities always win.
   */
  mode: external_exports2.union([external_exports2.literal("document"), external_exports2.literal("source"), external_exports2.literal("folder")]).optional()
}).strict();
var contentPointerSchema = external_exports2.object({
  cid: external_exports2.string().refine(isCanonicalRawCid, {
    message: "expected a canonical CIDv1 raw sha2-256 base32 CID"
  }),
  key: external_exports2.string().refine((value) => decodeBase64UrlOrNull(value)?.length === 32, {
    message: "expected base64url decoding to exactly 32 bytes"
  })
}).strict();
var signatureSchema = external_exports2.object({
  /** did:key of the sender's ed25519 signing key. */
  signerDid: external_exports2.string().regex(/^did:key:z[1-9A-HJ-NP-Za-km-z]+$/, "expected a did:key"),
  algorithm: external_exports2.literal("Ed25519"),
  /** base64url-encoded ed25519 signature over the JCS bytes of all other fields. */
  value: external_exports2.string().refine((value) => decodeBase64UrlOrNull(value)?.length === 64, {
    message: "expected base64url decoding to exactly 64 bytes"
  })
}).strict();
var unsignedShareEnvelopeSchema = external_exports2.object({
  version: external_exports2.literal(1),
  shareId: external_exports2.string().min(1),
  /** Full signed delegation chain, opaque serialized form. */
  delegation: external_exports2.string().min(1),
  authorizationTarget: authorizationTargetSchema,
  target: targetSchema,
  display: displaySchema,
  /** ISO 8601 UTC datetime. Advisory here; enforcement is the delegation's. */
  expiry: external_exports2.string().datetime(),
  /** Bearer-slice sealed-content pointer (see contentPointerSchema). */
  content: contentPointerSchema.optional()
}).strict();
var shareEnvelopeSchema = unsignedShareEnvelopeSchema.extend({ signature: signatureSchema }).strict();
var recipientMatcherSchema = external_exports2.discriminatedUnion("kind", [
  external_exports2.object({ kind: external_exports2.literal("exactEmail"), value: external_exports2.string().min(3).regex(/^[^@\s]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/) }).strict(),
  external_exports2.object({ kind: external_exports2.literal("emailDomain"), value: external_exports2.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/) }).strict(),
  external_exports2.object({ kind: external_exports2.literal("recipientDid"), value: external_exports2.string().regex(/^did:[a-z0-9]+:.+$/) }).strict(),
  external_exports2.object({ kind: external_exports2.literal("policyDigest"), value: external_exports2.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict(),
  external_exports2.object({ kind: external_exports2.literal("bearer") }).strict()
]);
var shareActionSchema = external_exports2.union([external_exports2.literal("read"), external_exports2.literal("list"), external_exports2.literal("edit")]);
var kvContentSourceSchema = external_exports2.object({
  kind: external_exports2.literal("kv"),
  space: external_exports2.string().min(1),
  path: external_exports2.string().min(1),
  action: external_exports2.literal("tinycloud.kv/get")
}).strict();
var sqlContentSourceSchema = external_exports2.object({
  kind: external_exports2.literal("sql"),
  space: external_exports2.string().min(1),
  database: external_exports2.string().min(1),
  path: external_exports2.string().min(1),
  statement: external_exports2.string().min(1),
  arguments: external_exports2.record(external_exports2.string(), external_exports2.number().int()),
  argumentsDigest: external_exports2.string().regex(/^[A-Za-z0-9_-]{43}$/),
  action: external_exports2.literal("tinycloud.sql/read")
}).strict();
var contentSourceSchema = external_exports2.discriminatedUnion("kind", [kvContentSourceSchema, sqlContentSourceSchema]);
var v2TargetSchema = external_exports2.object({
  origin: external_exports2.string().refine(isCanonicalHttpsOrigin, { message: "expected a canonical https origin" }),
  nodeAudience: external_exports2.string().min(1),
  spaceId: external_exports2.string().refine(isCanonicalPathSegment, { message: "expected a canonical space id" })
}).strict();
var shareDecryptionSchema = external_exports2.object({
  networkId: external_exports2.string().min(1),
  action: external_exports2.literal("tinycloud.encryption/decrypt")
}).strict();
var ownerAuthoritySchema = external_exports2.object({
  registrationCid: external_exports2.string().min(1),
  shareCid: external_exports2.string().min(1),
  envelopeCid: external_exports2.string().min(1),
  enforcementDelegation: external_exports2.record(external_exports2.string(), external_exports2.unknown()),
  outerEnvelope: external_exports2.record(external_exports2.string(), external_exports2.unknown()),
  /** Node-signed registration evidence; required by trusted policy adapters. */
  registrationReceipt: external_exports2.object({
    registration: external_exports2.record(external_exports2.string(), external_exports2.unknown()),
    proof: external_exports2.record(external_exports2.string(), external_exports2.unknown())
  }).strict().optional()
}).strict();
var contentMetadataSchema = external_exports2.object({
  mediaType: external_exports2.string().min(1).max(128).optional(),
  byteLength: external_exports2.number().int().nonnegative().max(100 * 1024 * 1024).optional(),
  filename: external_exports2.string().min(1).max(255).optional(),
  encoding: external_exports2.literal("utf-8").optional(),
  /** Encrypted presentation discriminator. The fixed entry point is index.html. */
  artifact: external_exports2.literal("html").optional()
}).strict();
var deliveryEmailSchema = external_exports2.string().email();
var unsignedShareEnvelopeV2BaseSchema = external_exports2.object({
  version: external_exports2.literal(2),
  shareId: external_exports2.string().min(1),
  recipientMatcher: recipientMatcherSchema,
  deliveryEmail: deliveryEmailSchema.optional(),
  actions: external_exports2.array(shareActionSchema).min(1).max(3),
  resource: resourceSelectorSchema,
  target: v2TargetSchema,
  delegationCid: external_exports2.string().min(1),
  authorityMaterialHandle: external_exports2.string().min(1),
  authorityMaterialDigest: external_exports2.string().regex(/^[A-Za-z0-9_-]{43}$/),
  decryption: shareDecryptionSchema.optional(),
  contentSource: contentSourceSchema,
  contentSourceDigest: external_exports2.string().regex(/^[A-Za-z0-9_-]{43}$/),
  authorizationTarget: authorizationTargetSchema,
  display: displaySchema,
  expiry: external_exports2.string().datetime(),
  encrypted: external_exports2.boolean(),
  content: contentPointerSchema.optional(),
  metadata: contentMetadataSchema,
  ownerAuthority: ownerAuthoritySchema.optional()
}).strict();
function validateV2Invariants(value, ctx) {
  const actions = [...value.actions];
  if (new Set(actions).size !== actions.length) ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["actions"], message: "actions must be unique" });
  if (actions.some((action, index) => action !== ["read", "list", "edit"].filter((candidate) => actions.includes(candidate))[index])) ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["actions"], message: "actions must be canonically ordered" });
  if (!value.encrypted && value.recipientMatcher.kind !== "policyDigest") ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["recipientMatcher"], message: "safe plaintext must carry only a matcher digest" });
  if (!value.encrypted && value.authorizationTarget.kind !== "policy") ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["encrypted"], message: "unencrypted content requires a policy target" });
  if (!value.encrypted && value.content !== void 0) ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["content"], message: "policy-only plaintext cannot carry content" });
  if (value.encrypted && (value.metadata.mediaType === void 0 || value.metadata.filename === void 0 || value.metadata.byteLength === void 0)) ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["metadata"], message: "encrypted shares must describe their content" });
  if (!value.encrypted && Object.keys(value.metadata).length !== 0) ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["metadata"], message: "policy-only plaintext cannot describe content" });
  if (!value.encrypted && value.metadata.encoding !== void 0) ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["metadata", "encoding"], message: "policy-only plaintext cannot carry content encoding" });
  if (value.metadata.artifact === "html" && (!value.encrypted || value.resource.kind !== "prefix" || !value.actions.includes("read") || !value.actions.includes("list"))) ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["metadata", "artifact"], message: "html artifacts require an encrypted readable prefix" });
  if (!value.encrypted && (value.display.senderName !== void 0 || value.display.filename !== void 0 || value.display.recipientHint !== void 0)) ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["display"], message: "policy-only plaintext cannot carry display metadata" });
  if (!value.encrypted && value.deliveryEmail !== void 0) ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["deliveryEmail"], message: "policy-only plaintext cannot carry delivery metadata" });
  if (value.recipientMatcher.kind === "exactEmail" && value.deliveryEmail !== void 0 && value.deliveryEmail !== value.recipientMatcher.value) ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["deliveryEmail"], message: "delivery email must match the exact matcher" });
  if (value.recipientMatcher.kind === "emailDomain" && value.deliveryEmail !== void 0 && value.deliveryEmail.toLowerCase().endsWith(`@${value.recipientMatcher.value}`) === false) ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["deliveryEmail"], message: "delivery email must belong to the matcher domain" });
  if (value.contentSource.kind === "kv" && value.contentSource.action !== "tinycloud.kv/get") ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["contentSource"], message: "source action mismatch" });
  if (value.contentSource.kind === "sql" && value.contentSource.action !== "tinycloud.sql/read") ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["contentSource"], message: "source action mismatch" });
}
var unsignedShareEnvelopeV2Schema = unsignedShareEnvelopeV2BaseSchema.superRefine(validateV2Invariants);
var shareEnvelopeV2Schema = unsignedShareEnvelopeV2BaseSchema.extend({ signature: signatureSchema }).strict().superRefine(validateV2Invariants);
var unifiedResourceSchema = external_exports2.string().refine((value) => {
  const marker = value.indexOf("/kv/");
  if (marker < 1) return false;
  const space = value.slice(0, marker);
  const legacy = space.startsWith("tinycloud://");
  if (legacy ? /[:/?#%]/.test(space.slice("tinycloud://".length)) : !space.startsWith("tinycloud:") || /[/?#%]/.test(space)) return false;
  const path = value.slice(marker + 4);
  return !path.startsWith("/") && !path.endsWith("/") && !path.includes("//") && path.split("/").every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}, { message: "expected canonical TinyCloud KV resource" });
var unifiedEncryptionNetworkSchema = external_exports2.string().refine((value) => {
  if (!value.startsWith("urn:tinycloud:encryption:")) return false;
  const rest = value.slice("urn:tinycloud:encryption:".length);
  const separator = rest.lastIndexOf(":");
  const owner = separator < 0 ? "" : rest.slice(0, separator);
  const network = separator < 0 ? "" : rest.slice(separator + 1);
  return owner.startsWith("did:") && owner.length > 4 && network.length > 0 && !/[:/%?#\s]/.test(network);
}, { message: "expected canonical TinyCloud encryption network" });
var unifiedEncryptionResourceSchema = external_exports2.string().refine((value) => {
  const prefix = "urn:tinycloud:encryption:";
  if (!value.startsWith(prefix)) return false;
  const match = /^(did:.+):([^/:?#\s]+)(?:\/(.+))?$/.exec(value.slice(prefix.length));
  if (match === null) return false;
  const path = match[3];
  return path === void 0 || path.split("/").every(
    (segment) => segment.length > 0 && segment !== "." && segment !== ".." && !/[\\:%?#\s]/.test(segment)
  );
}, { message: "expected a canonical TinyCloud encryption resource" });
var unifiedEncryptionKeyPathSchema = external_exports2.string().regex(/^share\/[^/]+$/).refine(
  (value) => {
    const segment = value.slice("share/".length);
    return segment !== "." && segment !== ".." && !/[\\:%?#\s]/.test(segment);
  },
  { message: "expected an exact share key path" }
);
var unifiedKvCapabilitySchema = external_exports2.object({
  kind: external_exports2.literal("kv"),
  resource: unifiedResourceSchema,
  selector: external_exports2.union([external_exports2.literal("exact"), external_exports2.literal("prefix")]),
  actions: external_exports2.array(external_exports2.union([
    external_exports2.literal("tinycloud.kv/get"),
    external_exports2.literal("tinycloud.kv/list"),
    external_exports2.literal("tinycloud.kv/metadata"),
    external_exports2.literal("tinycloud.kv/put")
  ])).min(1)
}).strict();
var unifiedEncryptionCapabilitySchema = external_exports2.object({
  kind: external_exports2.literal("encryption"),
  resource: unifiedEncryptionResourceSchema,
  action: external_exports2.literal("tinycloud.encryption/decrypt")
}).strict();
var unifiedCapabilitySchema = external_exports2.union([unifiedKvCapabilitySchema, unifiedEncryptionCapabilitySchema]);
var unifiedContentSourceSchema = external_exports2.object({
  shareId: external_exports2.string().min(1),
  kvResource: unifiedResourceSchema,
  selector: external_exports2.union([external_exports2.literal("exact"), external_exports2.literal("prefix")]),
  encryptionNetwork: unifiedEncryptionNetworkSchema,
  encryptionKeyPath: unifiedEncryptionKeyPathSchema.optional(),
  encryptedSymmetricKeyDigestHex: external_exports2.string().regex(/^[0-9a-f]{64}$/),
  keyVersion: external_exports2.number().int().positive(),
  mode: external_exports2.union([external_exports2.literal("mutable"), external_exports2.literal("immutable")]),
  initialCiphertextDigestHex: external_exports2.string().regex(/^[0-9a-f]{64}$/).optional()
}).strict();
var unifiedPolicyV1Schema = external_exports2.object({
  schema: external_exports2.literal("xyz.tinycloud.policy/policy/v1"),
  policyId: external_exports2.string().regex(/^pol_[a-z2-7]+$/),
  ownerDid: external_exports2.string().min(1),
  createdAt: external_exports2.string().datetime({ offset: true }),
  expiresAt: external_exports2.string().datetime({ offset: true }).optional(),
  contentSource: unifiedContentSourceSchema,
  capabilityCeiling: external_exports2.array(unifiedCapabilitySchema).min(2),
  signature: external_exports2.object({ suite: external_exports2.string().min(1), signerDid: external_exports2.string().min(1), value: external_exports2.string().min(1) }).strict()
}).strict();
var policyCredentialRequirementV1Schema = external_exports2.object({
  type: external_exports2.literal("TinyCloudPolicyCredentialRequirement"),
  version: external_exports2.literal(1),
  requirementDigest: external_exports2.string().regex(/^[A-Za-z0-9_-]{43}$/),
  descriptorDigest: external_exports2.string().regex(/^[A-Za-z0-9_-]{43}$/),
  issuerDid: external_exports2.string().min(1),
  issuerKid: external_exports2.string().min(1),
  profile: external_exports2.object({ id: external_exports2.string().min(1), version: external_exports2.literal(1) }).strict(),
  credentialType: external_exports2.object({ id: external_exports2.string().min(1), version: external_exports2.literal(1) }).strict()
}).strict();
var unifiedPolicyV2Schema = external_exports2.object({
  schema: external_exports2.literal("xyz.tinycloud.policy/policy/v2"),
  policyId: external_exports2.string().regex(/^pol_[a-z2-7]+$/),
  ownerDid: external_exports2.string().min(1),
  createdAt: external_exports2.string().datetime({ offset: true }),
  expiresAt: external_exports2.string().datetime({ offset: true }).optional(),
  contentSource: unifiedContentSourceSchema,
  capabilityCeiling: external_exports2.array(unifiedCapabilitySchema).min(2),
  credentialRequirement: policyCredentialRequirementV1Schema,
  signature: external_exports2.object({ suite: external_exports2.literal("Ed25519"), signerDid: external_exports2.string().min(1), value: external_exports2.string().min(1) }).strict()
}).strict();
var unifiedPolicySchema = external_exports2.discriminatedUnion("schema", [
  unifiedPolicyV1Schema,
  unifiedPolicyV2Schema
]);
var unifiedRootSchema = external_exports2.object({
  cid: external_exports2.string().min(1),
  authorization: external_exports2.string().regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/),
  role: external_exports2.union([external_exports2.literal("policy-authority"), external_exports2.literal("policy-enforcement")])
}).strict();
var attestedEnforcerBindingV2Schema = external_exports2.object({
  schema: external_exports2.literal("xyz.tinycloud.policy/attested-enforcer/v2"),
  enforcerDid: external_exports2.string().regex(/^did:key:z[1-9A-HJ-NP-Za-km-z]+$/),
  nodeAudience: external_exports2.string().min(1),
  attestationBindingDigestHex: external_exports2.string().regex(/^[0-9a-f]{64}$/),
  issuedAt: external_exports2.string().datetime({ offset: true }),
  expiresAt: external_exports2.string().datetime({ offset: true }),
  signature: external_exports2.object({ suite: external_exports2.literal("Ed25519"), signerDid: external_exports2.string().min(1), value: base64UrlString() }).strict()
}).strict();
var v3TargetSchema = external_exports2.object({
  origin: external_exports2.string().refine(isCanonicalHttpsOrigin, { message: "expected a canonical https origin" }),
  nodeAudience: external_exports2.string().min(1),
  spaceId: external_exports2.string().refine(isCanonicalPathSegment, { message: "expected a canonical space id" })
}).strict();
var ARTIFACT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{2,62}$/;
var artifactPinSchema = external_exports2.object({
  v: external_exports2.literal(1),
  artifactId: external_exports2.string().regex(ARTIFACT_ID_PATTERN),
  version: external_exports2.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  /** SHA-256 (lowercase hex) of the exact `manifest.json` bytes. The manifest itself stays an owner-side record. */
  manifestSha256: external_exports2.string().regex(/^[0-9a-f]{64}$/),
  /** An addressed share reads one exact file, so exactly one entry: the stored bytes (ciphertext) it will fetch. */
  files: external_exports2.array(external_exports2.object({
    path: external_exports2.string().min(1).max(255),
    sha256: external_exports2.string().regex(/^[0-9a-f]{64}$/),
    bytes: external_exports2.number().int().nonnegative()
  }).strict()).length(1)
}).strict();
var unsignedShareEnvelopeV3BaseSchema = external_exports2.object({
  version: external_exports2.literal(3),
  shareId: external_exports2.string().min(1),
  recipientMatcher: recipientMatcherSchema,
  deliveryEmail: deliveryEmailSchema.optional(),
  actions: external_exports2.array(shareActionSchema).min(1).max(3),
  resource: resourceSelectorSchema,
  target: v3TargetSchema,
  policy: unifiedPolicySchema,
  policyCid: external_exports2.string().min(1),
  policyRoot: unifiedRootSchema,
  enforcementRoot: unifiedRootSchema,
  attestedEnforcerBinding: attestedEnforcerBindingV2Schema,
  contentSource: unifiedContentSourceSchema,
  contentSourceDigestHex: external_exports2.string().regex(/^[0-9a-f]{64}$/),
  encryptionNetwork: unifiedEncryptionNetworkSchema,
  expiry: external_exports2.string().datetime({ offset: true }),
  display: displaySchema,
  encrypted: external_exports2.literal(true),
  metadata: contentMetadataSchema,
  /**
   * TC-1428: an owner-signed statement that this share reads one write-once artifact version. Additive: absent on
   * every other share, and covered by the envelope signature because the signature spans the whole unsigned object.
   * The shape is checked here; its binding to the content source is `verifyArtifactShare` in share-sdk.
   */
  artifactPin: artifactPinSchema.optional()
}).strict();
function validateV3Invariants(value, ctx) {
  const actions = [...value.actions];
  if (new Set(actions).size !== actions.length || actions.some((action, index) => action !== ["read", "list", "edit"].filter((candidate) => actions.includes(candidate))[index])) {
    ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["actions"], message: "actions must be unique and canonically ordered" });
  }
  if (value.policyRoot.role !== "policy-authority" || value.enforcementRoot.role !== "policy-enforcement") {
    ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["policyRoot", "role"], message: "root roles are fixed" });
  }
  if (value.policyCid.length === 0 || value.policyCid === value.policyRoot.cid || value.policyCid === value.enforcementRoot.cid) {
    ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["policyCid"], message: "policy CID must be distinct from both roots" });
  }
  if (value.contentSource.encryptionNetwork !== value.encryptionNetwork) {
    ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["encryptionNetwork"], message: "encryption network is not bound to the source" });
  }
  if (value.attestedEnforcerBinding.nodeAudience !== value.target.nodeAudience || value.attestedEnforcerBinding.signature.signerDid !== value.attestedEnforcerBinding.nodeAudience || Date.parse(value.attestedEnforcerBinding.expiresAt) < Date.parse(value.expiry)) {
    ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["attestedEnforcerBinding"], message: "enforcer binding does not cover the target and share lifetime" });
  }
  const encryptionKeyPath = value.contentSource.encryptionKeyPath;
  if (encryptionKeyPath !== void 0 && encryptionKeyPath !== `share/${value.contentSource.shareId}`) {
    ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["contentSource", "encryptionKeyPath"], message: "share key path must name this share" });
  }
  if (value.policy.contentSource.shareId !== value.contentSource.shareId || value.policy.contentSource.kvResource !== value.contentSource.kvResource || value.policy.contentSource.selector !== value.contentSource.selector || value.policy.contentSource.encryptionNetwork !== value.encryptionNetwork || value.policy.contentSource.encryptionKeyPath !== encryptionKeyPath || value.policy.contentSource.encryptedSymmetricKeyDigestHex !== value.contentSource.encryptedSymmetricKeyDigestHex || value.policy.contentSource.keyVersion !== value.contentSource.keyVersion || value.policy.contentSource.mode !== value.contentSource.mode || value.policy.contentSource.initialCiphertextDigestHex !== value.contentSource.initialCiphertextDigestHex) {
    ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["contentSource"], message: "content source is not bound to policy" });
  }
  if (value.policy.signature.suite !== "Ed25519" || value.policy.signature.signerDid !== value.policy.ownerDid) {
    ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["policy", "signature"], message: "policy must be signed by its owner" });
  }
  const kvCapabilities = value.policy.capabilityCeiling.filter((capability) => capability.kind === "kv");
  const expectedEncryptionResource = encryptionKeyPath === void 0 ? value.encryptionNetwork : `${value.encryptionNetwork}/${encryptionKeyPath}`;
  const decryptCapabilities = value.policy.capabilityCeiling.filter((capability) => capability.kind === "encryption" && capability.resource === expectedEncryptionResource && capability.action === "tinycloud.encryption/decrypt");
  if (value.policy.capabilityCeiling.length !== 2 || kvCapabilities.length !== 1 || decryptCapabilities.length !== 1 || kvCapabilities[0]?.resource !== value.contentSource.kvResource || kvCapabilities[0]?.selector !== value.contentSource.selector) {
    ctx.addIssue({ code: external_exports2.ZodIssueCode.custom, path: ["policy", "capabilityCeiling"], message: "policy ceiling must contain the exact decrypt resource" });
  }
}
var unsignedShareEnvelopeV3Schema = unsignedShareEnvelopeV3BaseSchema.superRefine(validateV3Invariants);
var shareEnvelopeV3Schema = unsignedShareEnvelopeV3BaseSchema.extend({ signature: signatureSchema }).strict().superRefine(validateV3Invariants);
var ENVELOPE_AAD_LABEL = "tinycloud-share-envelope-v1";
var AAD = utf8Bytes(ENVELOPE_AAD_LABEL);
function isPlainRecord(value) {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function assertNoLoneSurrogates(text) {
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit >= 56320 && unit <= 57343) {
      throw new TypeError(
        `cannot canonicalize string with unpaired low surrogate at index ${i}`
      );
    }
    if (unit >= 55296 && unit <= 56319) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 56320 && next <= 57343)) {
        throw new TypeError(
          `cannot canonicalize string with unpaired high surrogate at index ${i}`
        );
      }
      i++;
    }
  }
}
function serializeString(text) {
  assertNoLoneSurrogates(text);
  return JSON.stringify(text);
}
function serialize(value) {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return JSON.stringify(value);
    case "string":
      return serializeString(value);
    case "number":
      if (!Number.isFinite(value)) {
        throw new TypeError(`cannot canonicalize non-finite number: ${value}`);
      }
      return JSON.stringify(value);
    case "object":
      break;
    default:
      throw new TypeError(`cannot canonicalize value of type ${typeof value}`);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => serialize(item)).join(",")}]`;
  }
  if (!isPlainRecord(value)) {
    throw new TypeError("cannot canonicalize non-plain object");
  }
  const keys = Object.keys(value).sort();
  const members = [];
  for (const key of keys) {
    const member = value[key];
    if (member === void 0) continue;
    members.push(`${serializeString(key)}:${serialize(member)}`);
  }
  return `{${members.join(",")}}`;
}
function canonicalize(value) {
  return serialize(value);
}
var POLICY_ROOT_MAX_LIFETIME_SECONDS = 31 * 24 * 60 * 60;
var ARTIFACT_ROOT = "artifacts";
function parseArtifactVersionPath(path) {
  const match = /^artifacts\/([a-z0-9][a-z0-9_-]{2,62})\/versions\/([1-9][0-9]{0,14})\/([^/]+)$/.exec(path);
  if (match === null) return void 0;
  return { artifactId: match[1], version: Number(match[2]), file: match[3] };
}
var UNSAFE_FILENAME_CODE_POINT = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u;
function hasUnsafeFilenameCodePoint(value) {
  return UNSAFE_FILENAME_CODE_POINT.test(value);
}
function canonicalShareFilename(value) {
  const canonical = value.normalize("NFC");
  if (canonical.length === 0 || canonical === "." || canonical === ".." || canonical.includes("/") || canonical.includes("\\") || hasUnsafeFilenameCodePoint(canonical)) {
    throw new TypeError("share filename is unsafe");
  }
  return canonical;
}
function sha256Hex(bytes) {
  return Array.from(sha2562(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
var ARTIFACT_MANIFEST_NAME = "manifest.json";
var ARTIFACT_MANIFEST_VERSION = 1;
var ARTIFACT_MAX_PUBLISH_ATTEMPTS = 16;
var ARTIFACT_ID = /^[a-z0-9][a-z0-9_-]{2,62}$/;
var SHA256_HEX = /^[0-9a-f]{64}$/;
var ArtifactError = class extends Error {
  code;
  constructor(code22, message, options) {
    super(message, options);
    this.name = "ArtifactError";
    this.code = code22;
  }
};
function newArtifactId(random = (length23) => crypto.getRandomValues(new Uint8Array(length23))) {
  return `art_${Array.from(random(8), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
function assertArtifactId(value) {
  if (!ARTIFACT_ID.test(value)) {
    throw new ArtifactError("invalid-argument", "artifact id must be 3-63 characters of a-z, 0-9, '_' or '-', starting with a letter or digit");
  }
  return value;
}
function assertVersion(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new ArtifactError("invalid-argument", "artifact version must be a positive integer");
  return value;
}
function artifactVersionsPrefix(artifactId) {
  return `${ARTIFACT_ROOT}/${assertArtifactId(artifactId)}/versions/`;
}
function artifactVersionResource(artifactId, version) {
  return `${ARTIFACT_ROOT}/${assertArtifactId(artifactId)}/versions/${assertVersion(version)}`;
}
function artifactVersionFilePath(artifactId, version, filename) {
  return `${artifactVersionResource(artifactId, version)}/${filename}`;
}
function manifestBytes(manifest) {
  return new TextEncoder().encode(canonicalize(manifest));
}
function parseArtifactManifest(bytes) {
  let value;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new ArtifactError("corrupt", "artifact manifest is not valid JSON");
  }
  const fail = () => {
    throw new ArtifactError("corrupt", "artifact manifest is malformed");
  };
  if (value === null || typeof value !== "object" || Array.isArray(value)) return fail();
  const record = value;
  const allowed = ["v", "files", "createdAt", "parent", "note"];
  if (Object.keys(record).some((key) => !allowed.includes(key)) || record.v !== ARTIFACT_MANIFEST_VERSION) return fail();
  if (!Array.isArray(record.files) || record.files.length === 0) return fail();
  if (typeof record.createdAt !== "string" || Number.isNaN(Date.parse(record.createdAt))) return fail();
  if (record.parent !== null && (typeof record.parent !== "number" || !Number.isSafeInteger(record.parent) || record.parent < 1)) return fail();
  if (record.note !== void 0 && (typeof record.note !== "string" || record.note.length > 1024)) return fail();
  const seen = /* @__PURE__ */ new Set();
  const files = record.files.map((entry) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return fail();
    const file = entry;
    if (Object.keys(file).some((key) => !["path", "sha256", "bytes"].includes(key))) return fail();
    if (typeof file.path !== "string" || file.path === ARTIFACT_MANIFEST_NAME || seen.has(file.path)) return fail();
    try {
      canonicalShareFilename(file.path);
    } catch {
      return fail();
    }
    seen.add(file.path);
    if (typeof file.sha256 !== "string" || !SHA256_HEX.test(file.sha256)) return fail();
    if (typeof file.bytes !== "number" || !Number.isSafeInteger(file.bytes) || file.bytes < 0) return fail();
    return { path: file.path, sha256: file.sha256, bytes: file.bytes };
  });
  return {
    v: ARTIFACT_MANIFEST_VERSION,
    files,
    createdAt: record.createdAt,
    parent: record.parent,
    ...record.note === void 0 ? {} : { note: record.note }
  };
}
async function listArtifactVersions(store, artifactId) {
  const prefix = artifactVersionsPrefix(artifactId);
  const numbers = /* @__PURE__ */ new Map();
  for (const key of await store.list(prefix)) {
    if (!key.startsWith(prefix)) continue;
    const [segment, ...rest] = key.slice(prefix.length).split("/");
    if (!/^[1-9][0-9]{0,14}$/.test(segment ?? "") || rest.length === 0) continue;
    const version = Number(segment);
    numbers.set(version, (numbers.get(version) ?? false) || rest.join("/") === ARTIFACT_MANIFEST_NAME);
  }
  const summaries = [];
  for (const version of [...numbers.keys()].sort((a, b) => a - b)) {
    if (numbers.get(version) !== true) {
      summaries.push({ version, complete: false });
      continue;
    }
    const stored = await store.get(artifactVersionFilePath(artifactId, version, ARTIFACT_MANIFEST_NAME));
    if (stored === void 0) {
      summaries.push({ version, complete: false });
      continue;
    }
    try {
      summaries.push({ version, complete: true, manifest: parseArtifactManifest(stored), manifestSha256: sha256Hex(stored) });
    } catch (error) {
      if (!(error instanceof ArtifactError) || error.code !== "corrupt") throw error;
      summaries.push({ version, complete: false, corrupt: true });
    }
  }
  return summaries;
}
function sameContent(manifest, files) {
  if (manifest.files.length !== files.length) return false;
  return files.every((file) => manifest.files.some((candidate) => candidate.path === file.path && candidate.sha256 === file.sha256));
}
async function publishArtifactVersion(store, input) {
  const artifactId = assertArtifactId(input.artifactId);
  if (input.files.length === 0) throw new ArtifactError("invalid-argument", "an artifact version needs at least one file");
  const entries = [];
  const seen = /* @__PURE__ */ new Set();
  for (const file of input.files) {
    let path;
    try {
      path = canonicalShareFilename(file.filename);
    } catch {
      throw new ArtifactError("invalid-argument", "artifact filename must be one safe path segment");
    }
    if (path === ARTIFACT_MANIFEST_NAME) throw new ArtifactError("invalid-argument", `${ARTIFACT_MANIFEST_NAME} is reserved`);
    if (seen.has(path)) throw new ArtifactError("invalid-argument", "artifact filenames must be unique");
    seen.add(path);
    entries.push({ path, sha256: sha256Hex(file.bytes), bytes: file.bytes.byteLength });
  }
  entries.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const bytesByPath = new Map(input.files.map((file, index) => [canonicalShareFilename(file.filename), index]));
  const now = input.now ?? Date.now;
  for (let attempt = 0; attempt < ARTIFACT_MAX_PUBLISH_ATTEMPTS; attempt += 1) {
    const versions = await listArtifactVersions(store, artifactId);
    const latestComplete = [...versions].reverse().find((version2) => version2.complete);
    if (latestComplete?.manifest !== void 0 && sameContent(latestComplete.manifest, entries)) {
      return { artifactId, version: latestComplete.version, manifest: latestComplete.manifest, manifestSha256: latestComplete.manifestSha256, created: false };
    }
    const version = (versions.at(-1)?.version ?? 0) + 1;
    let lost = false;
    for (const entry of entries) {
      const source = input.files[bytesByPath.get(entry.path)];
      const key = artifactVersionFilePath(artifactId, version, entry.path);
      const written2 = await store.put(key, source.bytes, { ifNoneMatch: "*", ...source.contentType === void 0 ? {} : { contentType: source.contentType } });
      if (written2 === "exists") {
        const stored = await store.get(key);
        if (stored === void 0 || sha256Hex(stored) !== entry.sha256) {
          lost = true;
          break;
        }
      }
    }
    if (lost) continue;
    const manifest = {
      v: ARTIFACT_MANIFEST_VERSION,
      files: entries,
      createdAt: new Date(now()).toISOString(),
      parent: latestComplete?.version ?? null,
      ...input.note === void 0 ? {} : { note: input.note }
    };
    const manifestKey = artifactVersionFilePath(artifactId, version, ARTIFACT_MANIFEST_NAME);
    const encoded = manifestBytes(manifest);
    const written = await store.put(manifestKey, encoded, { ifNoneMatch: "*", contentType: "application/json" });
    if (written === "created") return { artifactId, version, manifest, manifestSha256: sha256Hex(encoded), created: true };
    const existing = await store.get(manifestKey);
    if (existing === void 0) continue;
    let theirs;
    try {
      theirs = parseArtifactManifest(existing);
    } catch (error) {
      if (error instanceof ArtifactError && error.code === "corrupt") continue;
      throw error;
    }
    const identical = theirs.files.length === entries.length && entries.every((entry) => theirs.files.some((file) => file.path === entry.path && file.sha256 === entry.sha256));
    if (identical) return { artifactId, version, manifest: theirs, manifestSha256: sha256Hex(existing), created: false };
  }
  throw new ArtifactError("conflict", "could not claim an artifact version number after repeated races; retry");
}
function buildArtifactPin(version, filename) {
  const entry = version.manifest.files.find((candidate) => candidate.path === filename);
  if (entry === void 0) throw new ArtifactError("invalid-argument", "artifact manifest does not list that file");
  return {
    v: 1,
    artifactId: version.artifactId,
    version: version.version,
    manifestSha256: version.manifestSha256,
    files: [{ path: entry.path, sha256: entry.sha256, bytes: entry.bytes }]
  };
}

// src/share/artifact-store.ts
var MAX_LIST_PAGES = 1e3;
function errorCode(error) {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : void 0;
}
function kvArtifactStore(kv) {
  return {
    async put(key, bytes, options) {
      const written = await kv.put(key, bytes.slice(), {
        ifNoneMatch: options.ifNoneMatch,
        contentType: options.contentType ?? "application/octet-stream"
      });
      if (written.ok) return "created";
      if (errorCode(written.error) === "KV_PRECONDITION_FAILED") return "exists";
      throw new ArtifactError("storage", `could not write ${key}: ${errorCode(written.error) ?? "unknown error"}`, { cause: written.error });
    },
    async get(key) {
      const read4 = await kv.get(key, { binary: true });
      if (read4.ok) return new Uint8Array(read4.data.data);
      if (errorCode(read4.error) === "KV_NOT_FOUND") return void 0;
      throw new ArtifactError("storage", `could not read ${key}: ${errorCode(read4.error) ?? "unknown error"}`, { cause: read4.error });
    },
    async list(prefix) {
      const keys = [];
      let cursor;
      for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
        const listed = await kv.list({ prefix, ...cursor === void 0 ? {} : { cursor } });
        if (!listed.ok) throw new ArtifactError("storage", `could not list ${prefix}: ${errorCode(listed.error) ?? "unknown error"}`, { cause: listed.error });
        keys.push(...listed.data.keys);
        if (listed.data.truncated !== true) return keys;
        if (listed.data.nextCursor === void 0) throw new ArtifactError("storage", `listing ${prefix} was truncated without a cursor`);
        cursor = listed.data.nextCursor;
      }
      throw new ArtifactError("storage", `listing ${prefix} exceeded ${MAX_LIST_PAGES} pages`);
    }
  };
}

// ../share-envelope/dist/index.js
var empty2 = new Uint8Array(0);
function equals3(aa, bb) {
  if (aa === bb) {
    return true;
  }
  if (aa.byteLength !== bb.byteLength) {
    return false;
  }
  for (let ii = 0; ii < aa.byteLength; ii++) {
    if (aa[ii] !== bb[ii]) {
      return false;
    }
  }
  return true;
}
function coerce3(o) {
  if (o instanceof Uint8Array && o.constructor.name === "Uint8Array") {
    return o;
  }
  if (o instanceof ArrayBuffer) {
    return new Uint8Array(o);
  }
  if (ArrayBuffer.isView(o)) {
    return new Uint8Array(o.buffer, o.byteOffset, o.byteLength);
  }
  throw new Error("Unknown type, must be binary type");
}
function base2(ALPHABET, name) {
  if (ALPHABET.length >= 255) {
    throw new TypeError("Alphabet too long");
  }
  var BASE_MAP = new Uint8Array(256);
  for (var j = 0; j < BASE_MAP.length; j++) {
    BASE_MAP[j] = 255;
  }
  for (var i = 0; i < ALPHABET.length; i++) {
    var x = ALPHABET.charAt(i);
    var xc = x.charCodeAt(0);
    if (BASE_MAP[xc] !== 255) {
      throw new TypeError(x + " is ambiguous");
    }
    BASE_MAP[xc] = i;
  }
  var BASE = ALPHABET.length;
  var LEADER = ALPHABET.charAt(0);
  var FACTOR = Math.log(BASE) / Math.log(256);
  var iFACTOR = Math.log(256) / Math.log(BASE);
  function encode33(source) {
    if (source instanceof Uint8Array)
      ;
    else if (ArrayBuffer.isView(source)) {
      source = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    } else if (Array.isArray(source)) {
      source = Uint8Array.from(source);
    }
    if (!(source instanceof Uint8Array)) {
      throw new TypeError("Expected Uint8Array");
    }
    if (source.length === 0) {
      return "";
    }
    var zeroes = 0;
    var length23 = 0;
    var pbegin = 0;
    var pend = source.length;
    while (pbegin !== pend && source[pbegin] === 0) {
      pbegin++;
      zeroes++;
    }
    var size = (pend - pbegin) * iFACTOR + 1 >>> 0;
    var b58 = new Uint8Array(size);
    while (pbegin !== pend) {
      var carry = source[pbegin];
      var i2 = 0;
      for (var it1 = size - 1; (carry !== 0 || i2 < length23) && it1 !== -1; it1--, i2++) {
        carry += 256 * b58[it1] >>> 0;
        b58[it1] = carry % BASE >>> 0;
        carry = carry / BASE >>> 0;
      }
      if (carry !== 0) {
        throw new Error("Non-zero carry");
      }
      length23 = i2;
      pbegin++;
    }
    var it2 = size - length23;
    while (it2 !== size && b58[it2] === 0) {
      it2++;
    }
    var str = LEADER.repeat(zeroes);
    for (; it2 < size; ++it2) {
      str += ALPHABET.charAt(b58[it2]);
    }
    return str;
  }
  function decodeUnsafe(source) {
    if (typeof source !== "string") {
      throw new TypeError("Expected String");
    }
    if (source.length === 0) {
      return new Uint8Array();
    }
    var psz = 0;
    if (source[psz] === " ") {
      return;
    }
    var zeroes = 0;
    var length23 = 0;
    while (source[psz] === LEADER) {
      zeroes++;
      psz++;
    }
    var size = (source.length - psz) * FACTOR + 1 >>> 0;
    var b256 = new Uint8Array(size);
    while (source[psz]) {
      var carry = BASE_MAP[source.charCodeAt(psz)];
      if (carry === 255) {
        return;
      }
      var i2 = 0;
      for (var it3 = size - 1; (carry !== 0 || i2 < length23) && it3 !== -1; it3--, i2++) {
        carry += BASE * b256[it3] >>> 0;
        b256[it3] = carry % 256 >>> 0;
        carry = carry / 256 >>> 0;
      }
      if (carry !== 0) {
        throw new Error("Non-zero carry");
      }
      length23 = i2;
      psz++;
    }
    if (source[psz] === " ") {
      return;
    }
    var it4 = size - length23;
    while (it4 !== size && b256[it4] === 0) {
      it4++;
    }
    var vch = new Uint8Array(zeroes + (size - it4));
    var j2 = zeroes;
    while (it4 !== size) {
      vch[j2++] = b256[it4++];
    }
    return vch;
  }
  function decode53(string) {
    var buffer = decodeUnsafe(string);
    if (buffer) {
      return buffer;
    }
    throw new Error(`Non-${name} character`);
  }
  return {
    encode: encode33,
    decodeUnsafe,
    decode: decode53
  };
}
var src2 = base2;
var _brrp__multiformats_scope_baseX2 = src2;
var base_x_default2 = _brrp__multiformats_scope_baseX2;
var Encoder2 = class {
  name;
  prefix;
  baseEncode;
  constructor(name, prefix, baseEncode) {
    this.name = name;
    this.prefix = prefix;
    this.baseEncode = baseEncode;
  }
  encode(bytes) {
    if (bytes instanceof Uint8Array) {
      return `${this.prefix}${this.baseEncode(bytes)}`;
    } else {
      throw Error("Unknown type, must be binary type");
    }
  }
};
var Decoder2 = class {
  name;
  prefix;
  baseDecode;
  prefixCodePoint;
  constructor(name, prefix, baseDecode) {
    this.name = name;
    this.prefix = prefix;
    const prefixCodePoint = prefix.codePointAt(0);
    if (prefixCodePoint === void 0) {
      throw new Error("Invalid prefix character");
    }
    this.prefixCodePoint = prefixCodePoint;
    this.baseDecode = baseDecode;
  }
  decode(text) {
    if (typeof text === "string") {
      if (text.codePointAt(0) !== this.prefixCodePoint) {
        throw Error(`Unable to decode multibase string ${JSON.stringify(text)}, ${this.name} decoder only supports inputs prefixed with ${this.prefix}`);
      }
      return this.baseDecode(text.slice(this.prefix.length));
    } else {
      throw Error("Can only multibase decode strings");
    }
  }
  or(decoder) {
    return or2(this, decoder);
  }
};
var ComposedDecoder2 = class {
  decoders;
  constructor(decoders) {
    this.decoders = decoders;
  }
  or(decoder) {
    return or2(this, decoder);
  }
  decode(input) {
    const prefix = input[0];
    const decoder = this.decoders[prefix];
    if (decoder != null) {
      return decoder.decode(input);
    } else {
      throw RangeError(`Unable to decode multibase string ${JSON.stringify(input)}, only inputs prefixed with ${Object.keys(this.decoders)} are supported`);
    }
  }
};
function or2(left, right) {
  return new ComposedDecoder2({
    ...left.decoders ?? { [left.prefix]: left },
    ...right.decoders ?? { [right.prefix]: right }
  });
}
var Codec2 = class {
  name;
  prefix;
  baseEncode;
  baseDecode;
  encoder;
  decoder;
  constructor(name, prefix, baseEncode, baseDecode) {
    this.name = name;
    this.prefix = prefix;
    this.baseEncode = baseEncode;
    this.baseDecode = baseDecode;
    this.encoder = new Encoder2(name, prefix, baseEncode);
    this.decoder = new Decoder2(name, prefix, baseDecode);
  }
  encode(input) {
    return this.encoder.encode(input);
  }
  decode(input) {
    return this.decoder.decode(input);
  }
};
function from2({ name, prefix, encode: encode33, decode: decode53 }) {
  return new Codec2(name, prefix, encode33, decode53);
}
function baseX2({ name, prefix, alphabet }) {
  const { encode: encode33, decode: decode53 } = base_x_default2(alphabet, name);
  return from2({
    prefix,
    name,
    encode: encode33,
    decode: (text) => coerce3(decode53(text))
  });
}
function decode5(string, alphabetIdx, bitsPerChar, name) {
  let end = string.length;
  while (string[end - 1] === "=") {
    --end;
  }
  const out = new Uint8Array(end * bitsPerChar / 8 | 0);
  let bits = 0;
  let buffer = 0;
  let written = 0;
  for (let i = 0; i < end; ++i) {
    const value = alphabetIdx[string[i]];
    if (value === void 0) {
      throw new SyntaxError(`Non-${name} character`);
    }
    buffer = buffer << bitsPerChar | value;
    bits += bitsPerChar;
    if (bits >= 8) {
      bits -= 8;
      out[written++] = 255 & buffer >> bits;
    }
  }
  if (bits >= bitsPerChar || (255 & buffer << 8 - bits) !== 0) {
    throw new SyntaxError("Unexpected end of data");
  }
  return out;
}
function encode3(data, alphabet, bitsPerChar) {
  const pad = alphabet[alphabet.length - 1] === "=";
  const mask = (1 << bitsPerChar) - 1;
  let out = "";
  let bits = 0;
  let buffer = 0;
  for (let i = 0; i < data.length; ++i) {
    buffer = buffer << 8 | data[i];
    bits += 8;
    while (bits > bitsPerChar) {
      bits -= bitsPerChar;
      out += alphabet[mask & buffer >> bits];
    }
  }
  if (bits !== 0) {
    out += alphabet[mask & buffer << bitsPerChar - bits];
  }
  if (pad) {
    while ((out.length * bitsPerChar & 7) !== 0) {
      out += "=";
    }
  }
  return out;
}
function createAlphabetIdx2(alphabet) {
  const alphabetIdx = {};
  for (let i = 0; i < alphabet.length; ++i) {
    alphabetIdx[alphabet[i]] = i;
  }
  return alphabetIdx;
}
function rfc46482({ name, prefix, bitsPerChar, alphabet }) {
  const alphabetIdx = createAlphabetIdx2(alphabet);
  return from2({
    prefix,
    name,
    encode(input) {
      return encode3(input, alphabet, bitsPerChar);
    },
    decode(input) {
      return decode5(input, alphabetIdx, bitsPerChar, name);
    }
  });
}
var base322 = rfc46482({
  prefix: "b",
  name: "base32",
  alphabet: "abcdefghijklmnopqrstuvwxyz234567",
  bitsPerChar: 5
});
var base32upper2 = rfc46482({
  prefix: "B",
  name: "base32upper",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567",
  bitsPerChar: 5
});
var base32pad2 = rfc46482({
  prefix: "c",
  name: "base32pad",
  alphabet: "abcdefghijklmnopqrstuvwxyz234567=",
  bitsPerChar: 5
});
var base32padupper2 = rfc46482({
  prefix: "C",
  name: "base32padupper",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567=",
  bitsPerChar: 5
});
var base32hex2 = rfc46482({
  prefix: "v",
  name: "base32hex",
  alphabet: "0123456789abcdefghijklmnopqrstuv",
  bitsPerChar: 5
});
var base32hexupper2 = rfc46482({
  prefix: "V",
  name: "base32hexupper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUV",
  bitsPerChar: 5
});
var base32hexpad2 = rfc46482({
  prefix: "t",
  name: "base32hexpad",
  alphabet: "0123456789abcdefghijklmnopqrstuv=",
  bitsPerChar: 5
});
var base32hexpadupper2 = rfc46482({
  prefix: "T",
  name: "base32hexpadupper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUV=",
  bitsPerChar: 5
});
var base32z2 = rfc46482({
  prefix: "h",
  name: "base32z",
  alphabet: "ybndrfg8ejkmcpqxot1uwisza345h769",
  bitsPerChar: 5
});
var base362 = baseX2({
  prefix: "k",
  name: "base36",
  alphabet: "0123456789abcdefghijklmnopqrstuvwxyz"
});
var base36upper2 = baseX2({
  prefix: "K",
  name: "base36upper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
});
var base58btc2 = baseX2({
  name: "base58btc",
  prefix: "z",
  alphabet: "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
});
var base58flickr2 = baseX2({
  name: "base58flickr",
  prefix: "Z",
  alphabet: "123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ"
});
var encode_12 = encode22;
var MSB2 = 128;
var REST2 = 127;
var MSBALL2 = ~REST2;
var INT2 = Math.pow(2, 31);
function encode22(num, out, offset) {
  out = out || [];
  offset = offset || 0;
  var oldOffset = offset;
  while (num >= INT2) {
    out[offset++] = num & 255 | MSB2;
    num /= 128;
  }
  while (num & MSBALL2) {
    out[offset++] = num & 255 | MSB2;
    num >>>= 7;
  }
  out[offset] = num | 0;
  encode22.bytes = offset - oldOffset + 1;
  return out;
}
var decode22 = read2;
var MSB$12 = 128;
var REST$12 = 127;
function read2(buf, offset) {
  var res = 0, offset = offset || 0, shift = 0, counter = offset, b, l = buf.length;
  do {
    if (counter >= l) {
      read2.bytes = 0;
      throw new RangeError("Could not decode varint");
    }
    b = buf[counter++];
    res += shift < 28 ? (b & REST$12) << shift : (b & REST$12) * Math.pow(2, shift);
    shift += 7;
  } while (b >= MSB$12);
  read2.bytes = counter - offset;
  return res;
}
var N12 = Math.pow(2, 7);
var N22 = Math.pow(2, 14);
var N32 = Math.pow(2, 21);
var N42 = Math.pow(2, 28);
var N52 = Math.pow(2, 35);
var N62 = Math.pow(2, 42);
var N72 = Math.pow(2, 49);
var N82 = Math.pow(2, 56);
var N92 = Math.pow(2, 63);
var length2 = function(value) {
  return value < N12 ? 1 : value < N22 ? 2 : value < N32 ? 3 : value < N42 ? 4 : value < N52 ? 5 : value < N62 ? 6 : value < N72 ? 7 : value < N82 ? 8 : value < N92 ? 9 : 10;
};
var varint2 = {
  encode: encode_12,
  decode: decode22,
  encodingLength: length2
};
var _brrp_varint2 = varint2;
var varint_default2 = _brrp_varint2;
function decode32(data, offset = 0) {
  const code22 = varint_default2.decode(data, offset);
  return [code22, varint_default2.decode.bytes];
}
function encodeTo2(int, target, offset = 0) {
  varint_default2.encode(int, target, offset);
  return target;
}
function encodingLength2(int) {
  return varint_default2.encodingLength(int);
}
function create2(code22, digest) {
  const size = digest.byteLength;
  const sizeOffset = encodingLength2(code22);
  const digestOffset = sizeOffset + encodingLength2(size);
  const bytes = new Uint8Array(digestOffset + size);
  encodeTo2(code22, bytes, 0);
  encodeTo2(size, bytes, sizeOffset);
  bytes.set(digest, digestOffset);
  return new Digest2(code22, size, digest, bytes);
}
function decode42(multihash) {
  const bytes = coerce3(multihash);
  const [code22, sizeOffset] = decode32(bytes);
  const [size, digestOffset] = decode32(bytes.subarray(sizeOffset));
  const digest = bytes.subarray(sizeOffset + digestOffset);
  if (digest.byteLength !== size) {
    throw new Error("Incorrect length");
  }
  return new Digest2(code22, size, digest, bytes);
}
function equals22(a, b) {
  if (a === b) {
    return true;
  } else {
    const data = b;
    return a.code === data.code && a.size === data.size && data.bytes instanceof Uint8Array && equals3(a.bytes, data.bytes);
  }
}
var Digest2 = class {
  code;
  size;
  digest;
  bytes;
  /**
   * Creates a multihash digest.
   */
  constructor(code22, size, digest, bytes) {
    this.code = code22;
    this.size = size;
    this.digest = digest;
    this.bytes = bytes;
  }
};
function format2(link2, base23) {
  const { bytes, version } = link2;
  switch (version) {
    case 0:
      return toStringV02(bytes, baseCache2(link2), base23 ?? base58btc2.encoder);
    default:
      return toStringV12(bytes, baseCache2(link2), base23 ?? base322.encoder);
  }
}
var cache2 = /* @__PURE__ */ new WeakMap();
function baseCache2(cid) {
  const baseCache23 = cache2.get(cid);
  if (baseCache23 == null) {
    const baseCache32 = /* @__PURE__ */ new Map();
    cache2.set(cid, baseCache32);
    return baseCache32;
  }
  return baseCache23;
}
var CID2 = class _CID2 {
  code;
  version;
  multihash;
  bytes;
  "/";
  /**
   * @param version - Version of the CID
   * @param code - Code of the codec content is encoded in, see https://github.com/multiformats/multicodec/blob/master/table.csv
   * @param multihash - (Multi)hash of the of the content.
   */
  constructor(version, code22, multihash, bytes) {
    this.code = code22;
    this.version = version;
    this.multihash = multihash;
    this.bytes = bytes;
    this["/"] = bytes;
  }
  /**
   * Signalling `cid.asCID === cid` has been replaced with `cid['/'] === cid.bytes`
   * please either use `CID.asCID(cid)` or switch to new signalling mechanism
   *
   * @deprecated
   */
  get asCID() {
    return this;
  }
  // ArrayBufferView
  get byteOffset() {
    return this.bytes.byteOffset;
  }
  // ArrayBufferView
  get byteLength() {
    return this.bytes.byteLength;
  }
  toV0() {
    switch (this.version) {
      case 0: {
        return this;
      }
      case 1: {
        const { code: code22, multihash } = this;
        if (code22 !== DAG_PB_CODE2) {
          throw new Error("Cannot convert a non dag-pb CID to CIDv0");
        }
        if (multihash.code !== SHA_256_CODE2) {
          throw new Error("Cannot convert non sha2-256 multihash CID to CIDv0");
        }
        return _CID2.createV0(multihash);
      }
      default: {
        throw Error(`Can not convert CID version ${this.version} to version 0. This is a bug please report`);
      }
    }
  }
  toV1() {
    switch (this.version) {
      case 0: {
        const { code: code22, digest } = this.multihash;
        const multihash = create2(code22, digest);
        return _CID2.createV1(this.code, multihash);
      }
      case 1: {
        return this;
      }
      default: {
        throw Error(`Can not convert CID version ${this.version} to version 1. This is a bug please report`);
      }
    }
  }
  equals(other) {
    return _CID2.equals(this, other);
  }
  static equals(self, other) {
    const unknown = other;
    return unknown != null && self.code === unknown.code && self.version === unknown.version && equals22(self.multihash, unknown.multihash);
  }
  toString(base23) {
    return format2(this, base23);
  }
  toJSON() {
    return { "/": format2(this) };
  }
  link() {
    return this;
  }
  [Symbol.toStringTag] = "CID";
  // Legacy
  [/* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom")]() {
    return `CID(${this.toString()})`;
  }
  /**
   * Takes any input `value` and returns a `CID` instance if it was
   * a `CID` otherwise returns `null`. If `value` is instanceof `CID`
   * it will return value back. If `value` is not instance of this CID
   * class, but is compatible CID it will return new instance of this
   * `CID` class. Otherwise returns null.
   *
   * This allows two different incompatible versions of CID library to
   * co-exist and interop as long as binary interface is compatible.
   */
  static asCID(input) {
    if (input == null) {
      return null;
    }
    const value = input;
    if (value instanceof _CID2) {
      return value;
    } else if (value["/"] != null && value["/"] === value.bytes || value.asCID === value) {
      const { version, code: code22, multihash, bytes } = value;
      return new _CID2(version, code22, multihash, bytes ?? encodeCID2(version, code22, multihash.bytes));
    } else if (value[cidSymbol2] === true) {
      const { version, multihash, code: code22 } = value;
      const digest = decode42(multihash);
      return _CID2.create(version, code22, digest);
    } else {
      return null;
    }
  }
  /**
   * @param version - Version of the CID
   * @param code - Code of the codec content is encoded in, see https://github.com/multiformats/multicodec/blob/master/table.csv
   * @param digest - (Multi)hash of the of the content.
   */
  static create(version, code22, digest) {
    if (typeof code22 !== "number") {
      throw new Error("String codecs are no longer supported");
    }
    if (!(digest.bytes instanceof Uint8Array)) {
      throw new Error("Invalid digest");
    }
    switch (version) {
      case 0: {
        if (code22 !== DAG_PB_CODE2) {
          throw new Error(`Version 0 CID must use dag-pb (code: ${DAG_PB_CODE2}) block encoding`);
        } else {
          return new _CID2(version, code22, digest, digest.bytes);
        }
      }
      case 1: {
        const bytes = encodeCID2(version, code22, digest.bytes);
        return new _CID2(version, code22, digest, bytes);
      }
      default: {
        throw new Error("Invalid version");
      }
    }
  }
  /**
   * Simplified version of `create` for CIDv0.
   */
  static createV0(digest) {
    return _CID2.create(0, DAG_PB_CODE2, digest);
  }
  /**
   * Simplified version of `create` for CIDv1.
   *
   * @param code - Content encoding format code.
   * @param digest - Multihash of the content.
   */
  static createV1(code22, digest) {
    return _CID2.create(1, code22, digest);
  }
  /**
   * Decoded a CID from its binary representation. The byte array must contain
   * only the CID with no additional bytes.
   *
   * An error will be thrown if the bytes provided do not contain a valid
   * binary representation of a CID.
   */
  static decode(bytes) {
    const [cid, remainder] = _CID2.decodeFirst(bytes);
    if (remainder.length !== 0) {
      throw new Error("Incorrect length");
    }
    return cid;
  }
  /**
   * Decoded a CID from its binary representation at the beginning of a byte
   * array.
   *
   * Returns an array with the first element containing the CID and the second
   * element containing the remainder of the original byte array. The remainder
   * will be a zero-length byte array if the provided bytes only contained a
   * binary CID representation.
   */
  static decodeFirst(bytes) {
    const specs = _CID2.inspectBytes(bytes);
    const prefixSize = specs.size - specs.multihashSize;
    const multihashBytes = coerce3(bytes.subarray(prefixSize, prefixSize + specs.multihashSize));
    if (multihashBytes.byteLength !== specs.multihashSize) {
      throw new Error("Incorrect length");
    }
    const digestBytes = multihashBytes.subarray(specs.multihashSize - specs.digestSize);
    const digest = new Digest2(specs.multihashCode, specs.digestSize, digestBytes, multihashBytes);
    const cid = specs.version === 0 ? _CID2.createV0(digest) : _CID2.createV1(specs.codec, digest);
    return [cid, bytes.subarray(specs.size)];
  }
  /**
   * Inspect the initial bytes of a CID to determine its properties.
   *
   * Involves decoding up to 4 varints. Typically this will require only 4 to 6
   * bytes but for larger multicodec code values and larger multihash digest
   * lengths these varints can be quite large. It is recommended that at least
   * 10 bytes be made available in the `initialBytes` argument for a complete
   * inspection.
   */
  static inspectBytes(initialBytes) {
    let offset = 0;
    const next = () => {
      const [i, length23] = decode32(initialBytes.subarray(offset));
      offset += length23;
      return i;
    };
    let version = next();
    let codec = DAG_PB_CODE2;
    if (version === 18) {
      version = 0;
      offset = 0;
    } else {
      codec = next();
    }
    if (version !== 0 && version !== 1) {
      throw new RangeError(`Invalid CID version ${version}`);
    }
    const prefixSize = offset;
    const multihashCode = next();
    const digestSize = next();
    const size = offset + digestSize;
    const multihashSize = size - prefixSize;
    return { version, codec, multihashCode, digestSize, multihashSize, size };
  }
  /**
   * Takes cid in a string representation and creates an instance. If `base`
   * decoder is not provided will use a default from the configuration. It will
   * throw an error if encoding of the CID is not compatible with supplied (or
   * a default decoder).
   */
  static parse(source, base23) {
    const [prefix, bytes] = parseCIDtoBytes2(source, base23);
    const cid = _CID2.decode(bytes);
    if (cid.version === 0 && source[0] !== "Q") {
      throw Error("Version 0 CID string must not include multibase prefix");
    }
    baseCache2(cid).set(prefix, source);
    return cid;
  }
};
function parseCIDtoBytes2(source, base23) {
  switch (source[0]) {
    // CIDv0 is parsed differently
    case "Q": {
      const decoder = base23 ?? base58btc2;
      return [
        base58btc2.prefix,
        decoder.decode(`${base58btc2.prefix}${source}`)
      ];
    }
    case base58btc2.prefix: {
      const decoder = base23 ?? base58btc2;
      return [base58btc2.prefix, decoder.decode(source)];
    }
    case base322.prefix: {
      const decoder = base23 ?? base322;
      return [base322.prefix, decoder.decode(source)];
    }
    case base362.prefix: {
      const decoder = base23 ?? base362;
      return [base362.prefix, decoder.decode(source)];
    }
    default: {
      if (base23 == null) {
        throw Error("To parse non base32, base36 or base58btc encoded CID multibase decoder must be provided");
      }
      return [source[0], base23.decode(source)];
    }
  }
}
function toStringV02(bytes, cache23, base23) {
  const { prefix } = base23;
  if (prefix !== base58btc2.prefix) {
    throw Error(`Cannot string encode V0 in ${base23.name} encoding`);
  }
  const cid = cache23.get(prefix);
  if (cid == null) {
    const cid2 = base23.encode(bytes).slice(1);
    cache23.set(prefix, cid2);
    return cid2;
  } else {
    return cid;
  }
}
function toStringV12(bytes, cache23, base23) {
  const { prefix } = base23;
  const cid = cache23.get(prefix);
  if (cid == null) {
    const cid2 = base23.encode(bytes);
    cache23.set(prefix, cid2);
    return cid2;
  } else {
    return cid;
  }
}
var DAG_PB_CODE2 = 112;
var SHA_256_CODE2 = 18;
function encodeCID2(version, code22, multihash) {
  const codeOffset = encodingLength2(version);
  const hashOffset = codeOffset + encodingLength2(code22);
  const bytes = new Uint8Array(hashOffset + multihash.byteLength);
  encodeTo2(version, bytes, 0);
  encodeTo2(code22, bytes, codeOffset);
  bytes.set(multihash, hashOffset);
  return bytes;
}
var cidSymbol2 = /* @__PURE__ */ Symbol.for("@ipld/js-cid/CID");
var code2 = 85;
var SHA256_CODE2 = 18;
function isCanonicalRawCid2(cidString) {
  let cid;
  try {
    cid = CID2.parse(cidString);
  } catch {
    return false;
  }
  return cid.version === 1 && cid.code === code2 && cid.multihash.code === SHA256_CODE2 && // `toString` of a parsed CID gives back the string it was parsed from; a fresh CID is encoded again.
  CID2.createV1(cid.code, cid.multihash).toString() === cidString;
}
var base642 = rfc46482({
  prefix: "m",
  name: "base64",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
  bitsPerChar: 6
});
var base64pad2 = rfc46482({
  prefix: "M",
  name: "base64pad",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",
  bitsPerChar: 6
});
var base64url2 = rfc46482({
  prefix: "u",
  name: "base64url",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_",
  bitsPerChar: 6
});
var base64urlpad2 = rfc46482({
  prefix: "U",
  name: "base64urlpad",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_=",
  bitsPerChar: 6
});
function fromBase64Url2(text) {
  const bytes = base64url2.baseDecode(text);
  if (base64url2.baseEncode(bytes) !== text) {
    throw new TypeError("non-canonical base64url input");
  }
  return bytes;
}
function utf8Bytes2(text) {
  return new TextEncoder().encode(text);
}
var ED25519_MULTICODEC_PREFIX2 = Uint8Array.of(237, 1);
function decodeBase64UrlOrNull2(value) {
  try {
    return fromBase64Url2(value);
  } catch {
    return null;
  }
}
var base64UrlString2 = () => external_exports.string().refine((value) => decodeBase64UrlOrNull2(value) !== null, {
  message: "expected strictly-decodable unpadded base64url"
});
function isCanonicalHttpsOrigin2(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.origin === value;
}
var sessionJwkCommonFields2 = {
  alg: external_exports.string().min(1).optional(),
  use: external_exports.string().min(1).optional(),
  key_ops: external_exports.array(external_exports.string().min(1)).optional(),
  kid: external_exports.string().min(1).optional(),
  ext: external_exports.boolean().optional()
};
var okpPrivateJwkSchema2 = external_exports.object({
  kty: external_exports.literal("OKP"),
  crv: external_exports.string().min(1),
  x: base64UrlString2(),
  d: base64UrlString2(),
  ...sessionJwkCommonFields2
}).strict();
var ecPrivateJwkSchema2 = external_exports.object({
  kty: external_exports.literal("EC"),
  crv: external_exports.string().min(1),
  x: base64UrlString2(),
  y: base64UrlString2(),
  d: base64UrlString2(),
  ...sessionJwkCommonFields2
}).strict();
var sessionJwkSchema2 = external_exports.discriminatedUnion("kty", [
  okpPrivateJwkSchema2,
  ecPrivateJwkSchema2
]);
var policyTargetSchema2 = external_exports.object({
  kind: external_exports.literal("policy"),
  policyCid: external_exports.string().min(1),
  /** Canonical policy bytes, base64url-encoded (bytes are not JSON). */
  policyBytes: base64UrlString2()
}).strict();
var bearerKeyTargetSchema2 = external_exports.object({
  kind: external_exports.literal("bearerKey"),
  sessionJwk: sessionJwkSchema2
}).strict();
var recipientDidTargetSchema2 = external_exports.object({
  kind: external_exports.literal("recipientDid"),
  did: external_exports.string().regex(/^did:[a-z0-9]+:.+$/, "expected a DID")
}).strict();
var authorizationTargetSchema2 = external_exports.discriminatedUnion("kind", [
  policyTargetSchema2,
  bearerKeyTargetSchema2,
  recipientDidTargetSchema2
]);
function isCanonicalResourcePath2(value) {
  if (value.length === 0) return false;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return false;
  if (/%2f|%5c|%2e/i.test(value)) return false;
  return value.split("/").every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}
function isCanonicalPathSegment2(value) {
  return isCanonicalResourcePath2(value) && !value.includes("/");
}
var resourceSelectorSchema2 = external_exports.object({
  kind: external_exports.union([external_exports.literal("exact"), external_exports.literal("prefix")]),
  path: external_exports.string().min(1)
}).strict().superRefine((selector, ctx) => {
  const body = selector.kind === "prefix" && selector.path.endsWith("/") ? selector.path.slice(0, -1) : selector.path;
  if (!isCanonicalResourcePath2(body)) {
    ctx.addIssue({
      code: external_exports.ZodIssueCode.custom,
      path: ["path"],
      message: "expected a canonical resource path (non-empty segments, no . or .. segments, no //, no backslash, no %2f/%5c/%2e, no control chars)"
    });
  }
});
var targetSchema2 = external_exports.object({
  origin: external_exports.string().refine(isCanonicalHttpsOrigin2, {
    message: "expected a canonical https origin (https://host[:port], nothing else)"
  }),
  nodeAudience: external_exports.string().min(1),
  spaceId: external_exports.string().refine(isCanonicalPathSegment2, {
    message: "expected a single canonical path segment (spaceId joins the resource URI; separators/traversal would alias grants)"
  }),
  resource: resourceSelectorSchema2
}).strict();
var displaySchema2 = external_exports.object({
  senderName: external_exports.string().optional(),
  filename: external_exports.string().optional(),
  recipientHint: external_exports.string().optional(),
  /**
   * Presentation preference only (viewer spec §1): may narrow, never widen;
   * capabilities always win.
   */
  mode: external_exports.union([external_exports.literal("document"), external_exports.literal("source"), external_exports.literal("folder")]).optional()
}).strict();
var contentPointerSchema2 = external_exports.object({
  cid: external_exports.string().refine(isCanonicalRawCid2, {
    message: "expected a canonical CIDv1 raw sha2-256 base32 CID"
  }),
  key: external_exports.string().refine((value) => decodeBase64UrlOrNull2(value)?.length === 32, {
    message: "expected base64url decoding to exactly 32 bytes"
  })
}).strict();
var signatureSchema2 = external_exports.object({
  /** did:key of the sender's ed25519 signing key. */
  signerDid: external_exports.string().regex(/^did:key:z[1-9A-HJ-NP-Za-km-z]+$/, "expected a did:key"),
  algorithm: external_exports.literal("Ed25519"),
  /** base64url-encoded ed25519 signature over the JCS bytes of all other fields. */
  value: external_exports.string().refine((value) => decodeBase64UrlOrNull2(value)?.length === 64, {
    message: "expected base64url decoding to exactly 64 bytes"
  })
}).strict();
var unsignedShareEnvelopeSchema2 = external_exports.object({
  version: external_exports.literal(1),
  shareId: external_exports.string().min(1),
  /** Full signed delegation chain, opaque serialized form. */
  delegation: external_exports.string().min(1),
  authorizationTarget: authorizationTargetSchema2,
  target: targetSchema2,
  display: displaySchema2,
  /** ISO 8601 UTC datetime. Advisory here; enforcement is the delegation's. */
  expiry: external_exports.string().datetime(),
  /** Bearer-slice sealed-content pointer (see contentPointerSchema). */
  content: contentPointerSchema2.optional()
}).strict();
var shareEnvelopeSchema2 = unsignedShareEnvelopeSchema2.extend({ signature: signatureSchema2 }).strict();
var recipientMatcherSchema2 = external_exports.discriminatedUnion("kind", [
  external_exports.object({ kind: external_exports.literal("exactEmail"), value: external_exports.string().min(3).regex(/^[^@\s]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/) }).strict(),
  external_exports.object({ kind: external_exports.literal("emailDomain"), value: external_exports.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/) }).strict(),
  external_exports.object({ kind: external_exports.literal("recipientDid"), value: external_exports.string().regex(/^did:[a-z0-9]+:.+$/) }).strict(),
  external_exports.object({ kind: external_exports.literal("policyDigest"), value: external_exports.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict(),
  external_exports.object({ kind: external_exports.literal("bearer") }).strict()
]);
var shareActionSchema2 = external_exports.union([external_exports.literal("read"), external_exports.literal("list"), external_exports.literal("edit")]);
var kvContentSourceSchema2 = external_exports.object({
  kind: external_exports.literal("kv"),
  space: external_exports.string().min(1),
  path: external_exports.string().min(1),
  action: external_exports.literal("tinycloud.kv/get")
}).strict();
var sqlContentSourceSchema2 = external_exports.object({
  kind: external_exports.literal("sql"),
  space: external_exports.string().min(1),
  database: external_exports.string().min(1),
  path: external_exports.string().min(1),
  statement: external_exports.string().min(1),
  arguments: external_exports.record(external_exports.string(), external_exports.number().int()),
  argumentsDigest: external_exports.string().regex(/^[A-Za-z0-9_-]{43}$/),
  action: external_exports.literal("tinycloud.sql/read")
}).strict();
var contentSourceSchema2 = external_exports.discriminatedUnion("kind", [kvContentSourceSchema2, sqlContentSourceSchema2]);
var v2TargetSchema2 = external_exports.object({
  origin: external_exports.string().refine(isCanonicalHttpsOrigin2, { message: "expected a canonical https origin" }),
  nodeAudience: external_exports.string().min(1),
  spaceId: external_exports.string().refine(isCanonicalPathSegment2, { message: "expected a canonical space id" })
}).strict();
var shareDecryptionSchema2 = external_exports.object({
  networkId: external_exports.string().min(1),
  action: external_exports.literal("tinycloud.encryption/decrypt")
}).strict();
var ownerAuthoritySchema2 = external_exports.object({
  registrationCid: external_exports.string().min(1),
  shareCid: external_exports.string().min(1),
  envelopeCid: external_exports.string().min(1),
  enforcementDelegation: external_exports.record(external_exports.string(), external_exports.unknown()),
  outerEnvelope: external_exports.record(external_exports.string(), external_exports.unknown()),
  /** Node-signed registration evidence; required by trusted policy adapters. */
  registrationReceipt: external_exports.object({
    registration: external_exports.record(external_exports.string(), external_exports.unknown()),
    proof: external_exports.record(external_exports.string(), external_exports.unknown())
  }).strict().optional()
}).strict();
var contentMetadataSchema2 = external_exports.object({
  mediaType: external_exports.string().min(1).max(128).optional(),
  byteLength: external_exports.number().int().nonnegative().max(100 * 1024 * 1024).optional(),
  filename: external_exports.string().min(1).max(255).optional(),
  encoding: external_exports.literal("utf-8").optional(),
  /** Encrypted presentation discriminator. The fixed entry point is index.html. */
  artifact: external_exports.literal("html").optional()
}).strict();
var deliveryEmailSchema2 = external_exports.string().email();
function isEnvelopeDeliveryEmail(value) {
  return deliveryEmailSchema2.safeParse(value).success;
}
var unsignedShareEnvelopeV2BaseSchema2 = external_exports.object({
  version: external_exports.literal(2),
  shareId: external_exports.string().min(1),
  recipientMatcher: recipientMatcherSchema2,
  deliveryEmail: deliveryEmailSchema2.optional(),
  actions: external_exports.array(shareActionSchema2).min(1).max(3),
  resource: resourceSelectorSchema2,
  target: v2TargetSchema2,
  delegationCid: external_exports.string().min(1),
  authorityMaterialHandle: external_exports.string().min(1),
  authorityMaterialDigest: external_exports.string().regex(/^[A-Za-z0-9_-]{43}$/),
  decryption: shareDecryptionSchema2.optional(),
  contentSource: contentSourceSchema2,
  contentSourceDigest: external_exports.string().regex(/^[A-Za-z0-9_-]{43}$/),
  authorizationTarget: authorizationTargetSchema2,
  display: displaySchema2,
  expiry: external_exports.string().datetime(),
  encrypted: external_exports.boolean(),
  content: contentPointerSchema2.optional(),
  metadata: contentMetadataSchema2,
  ownerAuthority: ownerAuthoritySchema2.optional()
}).strict();
function validateV2Invariants2(value, ctx) {
  const actions = [...value.actions];
  if (new Set(actions).size !== actions.length) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["actions"], message: "actions must be unique" });
  if (actions.some((action, index) => action !== ["read", "list", "edit"].filter((candidate) => actions.includes(candidate))[index])) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["actions"], message: "actions must be canonically ordered" });
  if (!value.encrypted && value.recipientMatcher.kind !== "policyDigest") ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["recipientMatcher"], message: "safe plaintext must carry only a matcher digest" });
  if (!value.encrypted && value.authorizationTarget.kind !== "policy") ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["encrypted"], message: "unencrypted content requires a policy target" });
  if (!value.encrypted && value.content !== void 0) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["content"], message: "policy-only plaintext cannot carry content" });
  if (value.encrypted && (value.metadata.mediaType === void 0 || value.metadata.filename === void 0 || value.metadata.byteLength === void 0)) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["metadata"], message: "encrypted shares must describe their content" });
  if (!value.encrypted && Object.keys(value.metadata).length !== 0) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["metadata"], message: "policy-only plaintext cannot describe content" });
  if (!value.encrypted && value.metadata.encoding !== void 0) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["metadata", "encoding"], message: "policy-only plaintext cannot carry content encoding" });
  if (value.metadata.artifact === "html" && (!value.encrypted || value.resource.kind !== "prefix" || !value.actions.includes("read") || !value.actions.includes("list"))) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["metadata", "artifact"], message: "html artifacts require an encrypted readable prefix" });
  if (!value.encrypted && (value.display.senderName !== void 0 || value.display.filename !== void 0 || value.display.recipientHint !== void 0)) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["display"], message: "policy-only plaintext cannot carry display metadata" });
  if (!value.encrypted && value.deliveryEmail !== void 0) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["deliveryEmail"], message: "policy-only plaintext cannot carry delivery metadata" });
  if (value.recipientMatcher.kind === "exactEmail" && value.deliveryEmail !== void 0 && value.deliveryEmail !== value.recipientMatcher.value) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["deliveryEmail"], message: "delivery email must match the exact matcher" });
  if (value.recipientMatcher.kind === "emailDomain" && value.deliveryEmail !== void 0 && value.deliveryEmail.toLowerCase().endsWith(`@${value.recipientMatcher.value}`) === false) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["deliveryEmail"], message: "delivery email must belong to the matcher domain" });
  if (value.contentSource.kind === "kv" && value.contentSource.action !== "tinycloud.kv/get") ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["contentSource"], message: "source action mismatch" });
  if (value.contentSource.kind === "sql" && value.contentSource.action !== "tinycloud.sql/read") ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["contentSource"], message: "source action mismatch" });
}
var unsignedShareEnvelopeV2Schema2 = unsignedShareEnvelopeV2BaseSchema2.superRefine(validateV2Invariants2);
var shareEnvelopeV2Schema2 = unsignedShareEnvelopeV2BaseSchema2.extend({ signature: signatureSchema2 }).strict().superRefine(validateV2Invariants2);
var unifiedResourceSchema2 = external_exports.string().refine((value) => {
  const marker = value.indexOf("/kv/");
  if (marker < 1) return false;
  const space = value.slice(0, marker);
  const legacy = space.startsWith("tinycloud://");
  if (legacy ? /[:/?#%]/.test(space.slice("tinycloud://".length)) : !space.startsWith("tinycloud:") || /[/?#%]/.test(space)) return false;
  const path = value.slice(marker + 4);
  return !path.startsWith("/") && !path.endsWith("/") && !path.includes("//") && path.split("/").every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}, { message: "expected canonical TinyCloud KV resource" });
var unifiedEncryptionNetworkSchema2 = external_exports.string().refine((value) => {
  if (!value.startsWith("urn:tinycloud:encryption:")) return false;
  const rest = value.slice("urn:tinycloud:encryption:".length);
  const separator = rest.lastIndexOf(":");
  const owner = separator < 0 ? "" : rest.slice(0, separator);
  const network = separator < 0 ? "" : rest.slice(separator + 1);
  return owner.startsWith("did:") && owner.length > 4 && network.length > 0 && !/[:/%?#\s]/.test(network);
}, { message: "expected canonical TinyCloud encryption network" });
var unifiedEncryptionResourceSchema2 = external_exports.string().refine((value) => {
  const prefix = "urn:tinycloud:encryption:";
  if (!value.startsWith(prefix)) return false;
  const match = /^(did:.+):([^/:?#\s]+)(?:\/(.+))?$/.exec(value.slice(prefix.length));
  if (match === null) return false;
  const path = match[3];
  return path === void 0 || path.split("/").every(
    (segment) => segment.length > 0 && segment !== "." && segment !== ".." && !/[\\:%?#\s]/.test(segment)
  );
}, { message: "expected a canonical TinyCloud encryption resource" });
var unifiedEncryptionKeyPathSchema2 = external_exports.string().regex(/^share\/[^/]+$/).refine(
  (value) => {
    const segment = value.slice("share/".length);
    return segment !== "." && segment !== ".." && !/[\\:%?#\s]/.test(segment);
  },
  { message: "expected an exact share key path" }
);
var unifiedKvCapabilitySchema2 = external_exports.object({
  kind: external_exports.literal("kv"),
  resource: unifiedResourceSchema2,
  selector: external_exports.union([external_exports.literal("exact"), external_exports.literal("prefix")]),
  actions: external_exports.array(external_exports.union([
    external_exports.literal("tinycloud.kv/get"),
    external_exports.literal("tinycloud.kv/list"),
    external_exports.literal("tinycloud.kv/metadata"),
    external_exports.literal("tinycloud.kv/put")
  ])).min(1)
}).strict();
var unifiedEncryptionCapabilitySchema2 = external_exports.object({
  kind: external_exports.literal("encryption"),
  resource: unifiedEncryptionResourceSchema2,
  action: external_exports.literal("tinycloud.encryption/decrypt")
}).strict();
var unifiedCapabilitySchema2 = external_exports.union([unifiedKvCapabilitySchema2, unifiedEncryptionCapabilitySchema2]);
var unifiedContentSourceSchema2 = external_exports.object({
  shareId: external_exports.string().min(1),
  kvResource: unifiedResourceSchema2,
  selector: external_exports.union([external_exports.literal("exact"), external_exports.literal("prefix")]),
  encryptionNetwork: unifiedEncryptionNetworkSchema2,
  encryptionKeyPath: unifiedEncryptionKeyPathSchema2.optional(),
  encryptedSymmetricKeyDigestHex: external_exports.string().regex(/^[0-9a-f]{64}$/),
  keyVersion: external_exports.number().int().positive(),
  mode: external_exports.union([external_exports.literal("mutable"), external_exports.literal("immutable")]),
  initialCiphertextDigestHex: external_exports.string().regex(/^[0-9a-f]{64}$/).optional()
}).strict();
var unifiedPolicyV1Schema2 = external_exports.object({
  schema: external_exports.literal("xyz.tinycloud.policy/policy/v1"),
  policyId: external_exports.string().regex(/^pol_[a-z2-7]+$/),
  ownerDid: external_exports.string().min(1),
  createdAt: external_exports.string().datetime({ offset: true }),
  expiresAt: external_exports.string().datetime({ offset: true }).optional(),
  contentSource: unifiedContentSourceSchema2,
  capabilityCeiling: external_exports.array(unifiedCapabilitySchema2).min(2),
  signature: external_exports.object({ suite: external_exports.string().min(1), signerDid: external_exports.string().min(1), value: external_exports.string().min(1) }).strict()
}).strict();
var policyCredentialRequirementV1Schema2 = external_exports.object({
  type: external_exports.literal("TinyCloudPolicyCredentialRequirement"),
  version: external_exports.literal(1),
  requirementDigest: external_exports.string().regex(/^[A-Za-z0-9_-]{43}$/),
  descriptorDigest: external_exports.string().regex(/^[A-Za-z0-9_-]{43}$/),
  issuerDid: external_exports.string().min(1),
  issuerKid: external_exports.string().min(1),
  profile: external_exports.object({ id: external_exports.string().min(1), version: external_exports.literal(1) }).strict(),
  credentialType: external_exports.object({ id: external_exports.string().min(1), version: external_exports.literal(1) }).strict()
}).strict();
var unifiedPolicyV2Schema2 = external_exports.object({
  schema: external_exports.literal("xyz.tinycloud.policy/policy/v2"),
  policyId: external_exports.string().regex(/^pol_[a-z2-7]+$/),
  ownerDid: external_exports.string().min(1),
  createdAt: external_exports.string().datetime({ offset: true }),
  expiresAt: external_exports.string().datetime({ offset: true }).optional(),
  contentSource: unifiedContentSourceSchema2,
  capabilityCeiling: external_exports.array(unifiedCapabilitySchema2).min(2),
  credentialRequirement: policyCredentialRequirementV1Schema2,
  signature: external_exports.object({ suite: external_exports.literal("Ed25519"), signerDid: external_exports.string().min(1), value: external_exports.string().min(1) }).strict()
}).strict();
var unifiedPolicySchema2 = external_exports.discriminatedUnion("schema", [
  unifiedPolicyV1Schema2,
  unifiedPolicyV2Schema2
]);
var unifiedRootSchema2 = external_exports.object({
  cid: external_exports.string().min(1),
  authorization: external_exports.string().regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/),
  role: external_exports.union([external_exports.literal("policy-authority"), external_exports.literal("policy-enforcement")])
}).strict();
var attestedEnforcerBindingV2Schema2 = external_exports.object({
  schema: external_exports.literal("xyz.tinycloud.policy/attested-enforcer/v2"),
  enforcerDid: external_exports.string().regex(/^did:key:z[1-9A-HJ-NP-Za-km-z]+$/),
  nodeAudience: external_exports.string().min(1),
  attestationBindingDigestHex: external_exports.string().regex(/^[0-9a-f]{64}$/),
  issuedAt: external_exports.string().datetime({ offset: true }),
  expiresAt: external_exports.string().datetime({ offset: true }),
  signature: external_exports.object({ suite: external_exports.literal("Ed25519"), signerDid: external_exports.string().min(1), value: base64UrlString2() }).strict()
}).strict();
var v3TargetSchema2 = external_exports.object({
  origin: external_exports.string().refine(isCanonicalHttpsOrigin2, { message: "expected a canonical https origin" }),
  nodeAudience: external_exports.string().min(1),
  spaceId: external_exports.string().refine(isCanonicalPathSegment2, { message: "expected a canonical space id" })
}).strict();
var ARTIFACT_ID_PATTERN2 = /^[a-z0-9][a-z0-9_-]{2,62}$/;
var artifactPinSchema2 = external_exports.object({
  v: external_exports.literal(1),
  artifactId: external_exports.string().regex(ARTIFACT_ID_PATTERN2),
  version: external_exports.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  /** SHA-256 (lowercase hex) of the exact `manifest.json` bytes. The manifest itself stays an owner-side record. */
  manifestSha256: external_exports.string().regex(/^[0-9a-f]{64}$/),
  /** An addressed share reads one exact file, so exactly one entry: the stored bytes (ciphertext) it will fetch. */
  files: external_exports.array(external_exports.object({
    path: external_exports.string().min(1).max(255),
    sha256: external_exports.string().regex(/^[0-9a-f]{64}$/),
    bytes: external_exports.number().int().nonnegative()
  }).strict()).length(1)
}).strict();
var unsignedShareEnvelopeV3BaseSchema2 = external_exports.object({
  version: external_exports.literal(3),
  shareId: external_exports.string().min(1),
  recipientMatcher: recipientMatcherSchema2,
  deliveryEmail: deliveryEmailSchema2.optional(),
  actions: external_exports.array(shareActionSchema2).min(1).max(3),
  resource: resourceSelectorSchema2,
  target: v3TargetSchema2,
  policy: unifiedPolicySchema2,
  policyCid: external_exports.string().min(1),
  policyRoot: unifiedRootSchema2,
  enforcementRoot: unifiedRootSchema2,
  attestedEnforcerBinding: attestedEnforcerBindingV2Schema2,
  contentSource: unifiedContentSourceSchema2,
  contentSourceDigestHex: external_exports.string().regex(/^[0-9a-f]{64}$/),
  encryptionNetwork: unifiedEncryptionNetworkSchema2,
  expiry: external_exports.string().datetime({ offset: true }),
  display: displaySchema2,
  encrypted: external_exports.literal(true),
  metadata: contentMetadataSchema2,
  /**
   * TC-1428: an owner-signed statement that this share reads one write-once artifact version. Additive: absent on
   * every other share, and covered by the envelope signature because the signature spans the whole unsigned object.
   * The shape is checked here; its binding to the content source is `verifyArtifactShare` in share-sdk.
   */
  artifactPin: artifactPinSchema2.optional()
}).strict();
function validateV3Invariants2(value, ctx) {
  const actions = [...value.actions];
  if (new Set(actions).size !== actions.length || actions.some((action, index) => action !== ["read", "list", "edit"].filter((candidate) => actions.includes(candidate))[index])) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["actions"], message: "actions must be unique and canonically ordered" });
  }
  if (value.policyRoot.role !== "policy-authority" || value.enforcementRoot.role !== "policy-enforcement") {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["policyRoot", "role"], message: "root roles are fixed" });
  }
  if (value.policyCid.length === 0 || value.policyCid === value.policyRoot.cid || value.policyCid === value.enforcementRoot.cid) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["policyCid"], message: "policy CID must be distinct from both roots" });
  }
  if (value.contentSource.encryptionNetwork !== value.encryptionNetwork) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["encryptionNetwork"], message: "encryption network is not bound to the source" });
  }
  if (value.attestedEnforcerBinding.nodeAudience !== value.target.nodeAudience || value.attestedEnforcerBinding.signature.signerDid !== value.attestedEnforcerBinding.nodeAudience || Date.parse(value.attestedEnforcerBinding.expiresAt) < Date.parse(value.expiry)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["attestedEnforcerBinding"], message: "enforcer binding does not cover the target and share lifetime" });
  }
  const encryptionKeyPath = value.contentSource.encryptionKeyPath;
  if (encryptionKeyPath !== void 0 && encryptionKeyPath !== `share/${value.contentSource.shareId}`) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["contentSource", "encryptionKeyPath"], message: "share key path must name this share" });
  }
  if (value.policy.contentSource.shareId !== value.contentSource.shareId || value.policy.contentSource.kvResource !== value.contentSource.kvResource || value.policy.contentSource.selector !== value.contentSource.selector || value.policy.contentSource.encryptionNetwork !== value.encryptionNetwork || value.policy.contentSource.encryptionKeyPath !== encryptionKeyPath || value.policy.contentSource.encryptedSymmetricKeyDigestHex !== value.contentSource.encryptedSymmetricKeyDigestHex || value.policy.contentSource.keyVersion !== value.contentSource.keyVersion || value.policy.contentSource.mode !== value.contentSource.mode || value.policy.contentSource.initialCiphertextDigestHex !== value.contentSource.initialCiphertextDigestHex) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["contentSource"], message: "content source is not bound to policy" });
  }
  if (value.policy.signature.suite !== "Ed25519" || value.policy.signature.signerDid !== value.policy.ownerDid) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["policy", "signature"], message: "policy must be signed by its owner" });
  }
  const kvCapabilities = value.policy.capabilityCeiling.filter((capability) => capability.kind === "kv");
  const expectedEncryptionResource = encryptionKeyPath === void 0 ? value.encryptionNetwork : `${value.encryptionNetwork}/${encryptionKeyPath}`;
  const decryptCapabilities = value.policy.capabilityCeiling.filter((capability) => capability.kind === "encryption" && capability.resource === expectedEncryptionResource && capability.action === "tinycloud.encryption/decrypt");
  if (value.policy.capabilityCeiling.length !== 2 || kvCapabilities.length !== 1 || decryptCapabilities.length !== 1 || kvCapabilities[0]?.resource !== value.contentSource.kvResource || kvCapabilities[0]?.selector !== value.contentSource.selector) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["policy", "capabilityCeiling"], message: "policy ceiling must contain the exact decrypt resource" });
  }
}
var unsignedShareEnvelopeV3Schema2 = unsignedShareEnvelopeV3BaseSchema2.superRefine(validateV3Invariants2);
var shareEnvelopeV3Schema2 = unsignedShareEnvelopeV3BaseSchema2.extend({ signature: signatureSchema2 }).strict().superRefine(validateV3Invariants2);
var ENVELOPE_AAD_LABEL2 = "tinycloud-share-envelope-v1";
var AAD2 = utf8Bytes2(ENVELOPE_AAD_LABEL2);
var LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
function isCanonicalEmailDomain(value) {
  if (value.length === 0 || value.length > 253) return false;
  const labels = value.split(".");
  return labels.length >= 2 && labels.every((label) => LABEL.test(label)) && !/^[0-9]+$/.test(labels.at(-1));
}
function canonicalMailbox(value) {
  const email = value.trim().toLowerCase();
  const at = email.indexOf("@");
  if (at <= 0 || at !== email.lastIndexOf("@")) return void 0;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64 || !/^[a-z0-9#$&'*+/=?^_`{|}~-]+(?:\.[a-z0-9#$&'*+/=?^_`{|}~-]+)*$/.test(local) || !isCanonicalEmailDomain(domain)) return void 0;
  return Object.freeze({ email, domain });
}
var POLICY_ROOT_MAX_LIFETIME_SECONDS2 = 31 * 24 * 60 * 60;

// src/share/short-links.ts
var SHORT_LINK_MAX_LIFE_SECONDS = LINK_TYPE_SPECS.share.maxLifeSeconds;
var LINK_EXPIRY_WARNING_URL = "https://tinycloud.xyz/delegations?from=link-expiry";
var LINK_EXPIRY_WARNING = `This share lasts longer than 30 days, so it is sent as a full link instead of a short one. The full link is long. Learn how permissions work: ${LINK_EXPIRY_WARNING_URL}`;
function linkFormForLifetime(lifetimeSeconds) {
  if (lifetimeSeconds < LINK_MIN_LIFE_SECONDS) return { form: "full", warning: false };
  if (lifetimeSeconds <= SHORT_LINK_MAX_LIFE_SECONDS) return { form: "short", warning: false };
  return { form: "full", warning: true };
}
function linkFailureReason(error, action) {
  const otherwise = `the link could not be ${action === "create" ? "created" : "deleted"}`;
  if (!(error instanceof LinkError)) return otherwise;
  if (error.code === "service_unavailable") return "the links service could not be reached";
  if (error.code === "invalid_response" || error.code === "response_too_large") return "the links service answered incorrectly";
  if (error.code === "service_refused") {
    if (error.serviceError === "rate_limited") return "the links service is rate limiting this client";
    if (error.serviceError === "capacity") return "the links service is at capacity";
    return action === "create" ? "the links service refused this share" : "the links service refused the request";
  }
  return otherwise;
}
function shortLinkFallbackNotice(error) {
  return `Warning: no short link (${linkFailureReason(error, "create")}); printing the full link instead. It works, but it is long and some mail clients may break it.`;
}
function shortLinkId(link2) {
  if (link2 === void 0) return void 0;
  try {
    const parsed = parseLink(link2, { trustedOrigins: [new URL(link2).origin] });
    return parsed.form === "short" ? parsed.id : void 0;
  } catch {
    return void 0;
  }
}
function createShareLinks(input) {
  const apiOrigin = input.apiOrigin ?? DEFAULT_LINKS_API_ORIGIN;
  const transport = {
    ...input.fetchFn === void 0 ? {} : { fetch: input.fetchFn },
    ...input.timeoutMs === void 0 ? {} : { timeoutMs: input.timeoutMs }
  };
  return {
    async show(published, options) {
      const material = published.deliveryMaterial;
      if (published.link.kind !== "policy") return { url: published.url, short: false };
      if (options.fullLink) return { url: published.url, short: false };
      const now = options.now ?? /* @__PURE__ */ new Date();
      const expiresAt = new Date(published.metadata.expiresAt);
      const choice = linkFormForLifetime((expiresAt.getTime() - now.getTime()) / 1e3);
      if (choice.form === "full") return { url: published.url, short: false, ...choice.warning ? { notice: LINK_EXPIRY_WARNING } : {} };
      try {
        const issuerKey = await input.signer();
        let sealed;
        if (material !== void 0) {
          sealed = { blob: fromBase64Url2(material.sealedEnvelope), key: fromBase64Url2(material.envelopeKey) };
        } else {
          const parsed = parseLink(published.url, { trustedOrigins: [published.metadata.origin] });
          if (parsed.form !== "full") throw new LinkError("invalid_argument");
          const opened = await openLinkRecord(parsed.record, parsed.key, { now });
          if (opened.type !== "share" || opened.header.issuer !== issuerKey.did || opened.header.bodyCid !== published.link.cid || opened.header.expiresAt !== published.metadata.expiresAt) {
            throw new LinkError("invalid_argument");
          }
          sealed = { blob: opened.body, key: parsed.key };
        }
        const created = await createLink({
          type: "share",
          sealed,
          issuerKey,
          apiOrigin,
          linkOrigin: new URL(published.url).origin,
          expiresAt,
          now,
          ...transport
        });
        return { url: created.link, short: true };
      } catch (error) {
        return { url: published.url, short: false, notice: shortLinkFallbackNotice(error) };
      }
    },
    async unlink(id) {
      return deleteLink({ id, issuerKey: await input.signer(), apiOrigin, ...transport });
    }
  };
}

// src/share/adapters.ts
import { publishEmailShareV3 } from "@tinycloud/node-sdk/share-publish";
import { EmailProofError, emailProofDescriptor } from "@tinycloud/node-sdk/credentials";

// src/share/errors.ts
var SharePublishAuthorityError = class extends Error {
  constructor(failure, options) {
    super(failure.kind, options);
    this.failure = failure;
    this.name = "SharePublishAuthorityError";
  }
};
var ShareHistoryRetryError = class extends Error {
  constructor(profile) {
    super("sender history changed during the operation");
    this.profile = profile;
    this.name = "ShareHistoryRetryError";
  }
  code = "SHARE_HISTORY_RETRY";
};
var ShareHistoryUnreadableError = class extends Error {
  constructor() {
    super("share history is unavailable");
    this.name = "ShareHistoryUnreadableError";
  }
};
var ShareHistoryReadError = class extends Error {
  constructor() {
    super("share history could not be read");
    this.name = "ShareHistoryReadError";
  }
};
var HISTORY_WRITE_ERROR_CODES = { EACCES: true, EPERM: true, EROFS: true, ENOSPC: true, EDQUOT: true, EIO: true };
function shareHistoryReason(error) {
  if (error instanceof ShareHistoryUnreadableError) return "HISTORY_UNREADABLE";
  if (error instanceof ShareHistoryReadError) return "HISTORY_READ_FAILED";
  const code4 = typeof error === "object" && error !== null && "code" in error ? error.code : void 0;
  return typeof code4 === "string" && HISTORY_WRITE_ERROR_CODES[code4] === true ? "HISTORY_WRITE_FAILED" : "HISTORY_UNAVAILABLE";
}

// src/share/space-not-ready.ts
function isSpaceNotFound(error) {
  if (typeof error !== "object" || error === null) return false;
  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  if (!/space not found/i.test(message)) return false;
  const meta = "meta" in error && typeof error.meta === "object" && error.meta !== null ? error.meta : void 0;
  const status = meta !== void 0 && "status" in meta ? meta.status : void 0;
  return status === 404 || /\b404\b/.test(message);
}
function spaceNotReadyFailure(cause) {
  return new SharePublishAuthorityError({ kind: "space-not-ready" }, { cause });
}
function failIfSpaceNotReady(result) {
  if (!result.ok && isSpaceNotFound(result.error)) throw spaceNotReadyFailure(result.error);
}
function artifactSpaceNotReady(error) {
  return error instanceof ArtifactError && isSpaceNotFound(error.cause) ? spaceNotReadyFailure(error.cause) : error;
}

// src/share/adapters.ts
import { chmod, link, open as open2, readFile, stat, unlink } from "fs/promises";
import { dirname, join } from "path";
import { createHash } from "crypto";
import { createProfileRegistryCacheStore, createProfileRegistrySequenceStore, writeJsonAtomic } from "@tinycloud/operations/state";
import { withoutBearer } from "@tinycloud/operations/delegation-binding";

// ../share-sdk/dist/index.js
var __defProp2 = Object.defineProperty;
var __export2 = (target, all) => {
  for (var name in all)
    __defProp2(target, name, { get: all[name], enumerable: true });
};
var UNSAFE_FILENAME_CODE_POINT2 = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u;
function hasUnsafeFilenameCodePoint2(value) {
  return UNSAFE_FILENAME_CODE_POINT2.test(value);
}
function canonicalShareFilename2(value) {
  const canonical = value.normalize("NFC");
  if (canonical.length === 0 || canonical === "." || canonical === ".." || canonical.includes("/") || canonical.includes("\\") || hasUnsafeFilenameCodePoint2(canonical)) {
    throw new TypeError("share filename is unsafe");
  }
  return canonical;
}
var external_exports3 = {};
__export2(external_exports3, {
  BRAND: () => BRAND2,
  DIRTY: () => DIRTY2,
  EMPTY_PATH: () => EMPTY_PATH2,
  INVALID: () => INVALID2,
  NEVER: () => NEVER2,
  OK: () => OK2,
  ParseStatus: () => ParseStatus2,
  Schema: () => ZodType2,
  ZodAny: () => ZodAny2,
  ZodArray: () => ZodArray2,
  ZodBigInt: () => ZodBigInt2,
  ZodBoolean: () => ZodBoolean2,
  ZodBranded: () => ZodBranded2,
  ZodCatch: () => ZodCatch2,
  ZodDate: () => ZodDate2,
  ZodDefault: () => ZodDefault2,
  ZodDiscriminatedUnion: () => ZodDiscriminatedUnion2,
  ZodEffects: () => ZodEffects2,
  ZodEnum: () => ZodEnum2,
  ZodError: () => ZodError2,
  ZodFirstPartyTypeKind: () => ZodFirstPartyTypeKind2,
  ZodFunction: () => ZodFunction2,
  ZodIntersection: () => ZodIntersection2,
  ZodIssueCode: () => ZodIssueCode2,
  ZodLazy: () => ZodLazy2,
  ZodLiteral: () => ZodLiteral2,
  ZodMap: () => ZodMap2,
  ZodNaN: () => ZodNaN2,
  ZodNativeEnum: () => ZodNativeEnum2,
  ZodNever: () => ZodNever2,
  ZodNull: () => ZodNull2,
  ZodNullable: () => ZodNullable2,
  ZodNumber: () => ZodNumber2,
  ZodObject: () => ZodObject2,
  ZodOptional: () => ZodOptional2,
  ZodParsedType: () => ZodParsedType2,
  ZodPipeline: () => ZodPipeline2,
  ZodPromise: () => ZodPromise2,
  ZodReadonly: () => ZodReadonly2,
  ZodRecord: () => ZodRecord2,
  ZodSchema: () => ZodType2,
  ZodSet: () => ZodSet2,
  ZodString: () => ZodString2,
  ZodSymbol: () => ZodSymbol2,
  ZodTransformer: () => ZodEffects2,
  ZodTuple: () => ZodTuple2,
  ZodType: () => ZodType2,
  ZodUndefined: () => ZodUndefined2,
  ZodUnion: () => ZodUnion2,
  ZodUnknown: () => ZodUnknown2,
  ZodVoid: () => ZodVoid2,
  addIssueToContext: () => addIssueToContext2,
  any: () => anyType2,
  array: () => arrayType2,
  bigint: () => bigIntType2,
  boolean: () => booleanType2,
  coerce: () => coerce4,
  custom: () => custom2,
  date: () => dateType2,
  datetimeRegex: () => datetimeRegex2,
  defaultErrorMap: () => en_default2,
  discriminatedUnion: () => discriminatedUnionType2,
  effect: () => effectsType2,
  enum: () => enumType2,
  function: () => functionType2,
  getErrorMap: () => getErrorMap2,
  getParsedType: () => getParsedType2,
  instanceof: () => instanceOfType2,
  intersection: () => intersectionType2,
  isAborted: () => isAborted2,
  isAsync: () => isAsync2,
  isDirty: () => isDirty2,
  isValid: () => isValid2,
  late: () => late2,
  lazy: () => lazyType2,
  literal: () => literalType2,
  makeIssue: () => makeIssue2,
  map: () => mapType2,
  nan: () => nanType2,
  nativeEnum: () => nativeEnumType2,
  never: () => neverType2,
  null: () => nullType2,
  nullable: () => nullableType2,
  number: () => numberType2,
  object: () => objectType2,
  objectUtil: () => objectUtil2,
  oboolean: () => oboolean2,
  onumber: () => onumber2,
  optional: () => optionalType2,
  ostring: () => ostring2,
  pipeline: () => pipelineType2,
  preprocess: () => preprocessType2,
  promise: () => promiseType2,
  quotelessJson: () => quotelessJson2,
  record: () => recordType2,
  set: () => setType2,
  setErrorMap: () => setErrorMap2,
  strictObject: () => strictObjectType2,
  string: () => stringType2,
  symbol: () => symbolType2,
  transformer: () => effectsType2,
  tuple: () => tupleType2,
  undefined: () => undefinedType2,
  union: () => unionType2,
  unknown: () => unknownType2,
  util: () => util2,
  void: () => voidType2
});
var util2;
(function(util22) {
  util22.assertEqual = (_) => {
  };
  function assertIs(_arg) {
  }
  util22.assertIs = assertIs;
  function assertNever(_x) {
    throw new Error();
  }
  util22.assertNever = assertNever;
  util22.arrayToEnum = (items) => {
    const obj = {};
    for (const item of items) {
      obj[item] = item;
    }
    return obj;
  };
  util22.getValidEnumValues = (obj) => {
    const validKeys = util22.objectKeys(obj).filter((k) => typeof obj[obj[k]] !== "number");
    const filtered = {};
    for (const k of validKeys) {
      filtered[k] = obj[k];
    }
    return util22.objectValues(filtered);
  };
  util22.objectValues = (obj) => {
    return util22.objectKeys(obj).map(function(e) {
      return obj[e];
    });
  };
  util22.objectKeys = typeof Object.keys === "function" ? (obj) => Object.keys(obj) : (object4) => {
    const keys = [];
    for (const key in object4) {
      if (Object.prototype.hasOwnProperty.call(object4, key)) {
        keys.push(key);
      }
    }
    return keys;
  };
  util22.find = (arr, checker) => {
    for (const item of arr) {
      if (checker(item))
        return item;
    }
    return void 0;
  };
  util22.isInteger = typeof Number.isInteger === "function" ? (val) => Number.isInteger(val) : (val) => typeof val === "number" && Number.isFinite(val) && Math.floor(val) === val;
  function joinValues(array, separator = " | ") {
    return array.map((val) => typeof val === "string" ? `'${val}'` : val).join(separator);
  }
  util22.joinValues = joinValues;
  util22.jsonStringifyReplacer = (_, value) => {
    if (typeof value === "bigint") {
      return value.toString();
    }
    return value;
  };
})(util2 || (util2 = {}));
var objectUtil2;
(function(objectUtil22) {
  objectUtil22.mergeShapes = (first, second) => {
    return {
      ...first,
      ...second
      // second overwrites first
    };
  };
})(objectUtil2 || (objectUtil2 = {}));
var ZodParsedType2 = util2.arrayToEnum([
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
var getParsedType2 = (data) => {
  const t = typeof data;
  switch (t) {
    case "undefined":
      return ZodParsedType2.undefined;
    case "string":
      return ZodParsedType2.string;
    case "number":
      return Number.isNaN(data) ? ZodParsedType2.nan : ZodParsedType2.number;
    case "boolean":
      return ZodParsedType2.boolean;
    case "function":
      return ZodParsedType2.function;
    case "bigint":
      return ZodParsedType2.bigint;
    case "symbol":
      return ZodParsedType2.symbol;
    case "object":
      if (Array.isArray(data)) {
        return ZodParsedType2.array;
      }
      if (data === null) {
        return ZodParsedType2.null;
      }
      if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
        return ZodParsedType2.promise;
      }
      if (typeof Map !== "undefined" && data instanceof Map) {
        return ZodParsedType2.map;
      }
      if (typeof Set !== "undefined" && data instanceof Set) {
        return ZodParsedType2.set;
      }
      if (typeof Date !== "undefined" && data instanceof Date) {
        return ZodParsedType2.date;
      }
      return ZodParsedType2.object;
    default:
      return ZodParsedType2.unknown;
  }
};
var ZodIssueCode2 = util2.arrayToEnum([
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
var quotelessJson2 = (obj) => {
  const json = JSON.stringify(obj, null, 2);
  return json.replace(/"([^"]+)":/g, "$1:");
};
var ZodError2 = class _ZodError2 extends Error {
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
    if (!(value instanceof _ZodError2)) {
      throw new Error(`Not a ZodError: ${value}`);
    }
  }
  toString() {
    return this.message;
  }
  get message() {
    return JSON.stringify(this.issues, util2.jsonStringifyReplacer, 2);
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
ZodError2.create = (issues) => {
  const error = new ZodError2(issues);
  return error;
};
var errorMap2 = (issue, _ctx) => {
  let message;
  switch (issue.code) {
    case ZodIssueCode2.invalid_type:
      if (issue.received === ZodParsedType2.undefined) {
        message = "Required";
      } else {
        message = `Expected ${issue.expected}, received ${issue.received}`;
      }
      break;
    case ZodIssueCode2.invalid_literal:
      message = `Invalid literal value, expected ${JSON.stringify(issue.expected, util2.jsonStringifyReplacer)}`;
      break;
    case ZodIssueCode2.unrecognized_keys:
      message = `Unrecognized key(s) in object: ${util2.joinValues(issue.keys, ", ")}`;
      break;
    case ZodIssueCode2.invalid_union:
      message = `Invalid input`;
      break;
    case ZodIssueCode2.invalid_union_discriminator:
      message = `Invalid discriminator value. Expected ${util2.joinValues(issue.options)}`;
      break;
    case ZodIssueCode2.invalid_enum_value:
      message = `Invalid enum value. Expected ${util2.joinValues(issue.options)}, received '${issue.received}'`;
      break;
    case ZodIssueCode2.invalid_arguments:
      message = `Invalid function arguments`;
      break;
    case ZodIssueCode2.invalid_return_type:
      message = `Invalid function return type`;
      break;
    case ZodIssueCode2.invalid_date:
      message = `Invalid date`;
      break;
    case ZodIssueCode2.invalid_string:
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
          util2.assertNever(issue.validation);
        }
      } else if (issue.validation !== "regex") {
        message = `Invalid ${issue.validation}`;
      } else {
        message = "Invalid";
      }
      break;
    case ZodIssueCode2.too_small:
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
    case ZodIssueCode2.too_big:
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
    case ZodIssueCode2.custom:
      message = `Invalid input`;
      break;
    case ZodIssueCode2.invalid_intersection_types:
      message = `Intersection results could not be merged`;
      break;
    case ZodIssueCode2.not_multiple_of:
      message = `Number must be a multiple of ${issue.multipleOf}`;
      break;
    case ZodIssueCode2.not_finite:
      message = "Number must be finite";
      break;
    default:
      message = _ctx.defaultError;
      util2.assertNever(issue);
  }
  return { message };
};
var en_default2 = errorMap2;
var overrideErrorMap2 = en_default2;
function setErrorMap2(map) {
  overrideErrorMap2 = map;
}
function getErrorMap2() {
  return overrideErrorMap2;
}
var makeIssue2 = (params) => {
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
var EMPTY_PATH2 = [];
function addIssueToContext2(ctx, issueData) {
  const overrideMap = getErrorMap2();
  const issue = makeIssue2({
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
      overrideMap === en_default2 ? void 0 : en_default2
      // then global default map
    ].filter((x) => !!x)
  });
  ctx.common.issues.push(issue);
}
var ParseStatus2 = class _ParseStatus2 {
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
        return INVALID2;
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
    return _ParseStatus2.mergeObjectSync(status, syncPairs);
  }
  static mergeObjectSync(status, pairs) {
    const finalObject = {};
    for (const pair of pairs) {
      const { key, value } = pair;
      if (key.status === "aborted")
        return INVALID2;
      if (value.status === "aborted")
        return INVALID2;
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
var INVALID2 = Object.freeze({
  status: "aborted"
});
var DIRTY2 = (value) => ({ status: "dirty", value });
var OK2 = (value) => ({ status: "valid", value });
var isAborted2 = (x) => x.status === "aborted";
var isDirty2 = (x) => x.status === "dirty";
var isValid2 = (x) => x.status === "valid";
var isAsync2 = (x) => typeof Promise !== "undefined" && x instanceof Promise;
var errorUtil2;
(function(errorUtil22) {
  errorUtil22.errToObj = (message) => typeof message === "string" ? { message } : message || {};
  errorUtil22.toString = (message) => typeof message === "string" ? message : message?.message;
})(errorUtil2 || (errorUtil2 = {}));
var ParseInputLazyPath2 = class {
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
var handleResult2 = (ctx, result) => {
  if (isValid2(result)) {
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
        const error = new ZodError2(ctx.common.issues);
        this._error = error;
        return this._error;
      }
    };
  }
};
function processCreateParams2(params) {
  if (!params)
    return {};
  const { errorMap: errorMap22, invalid_type_error, required_error, description } = params;
  if (errorMap22 && (invalid_type_error || required_error)) {
    throw new Error(`Can't use "invalid_type_error" or "required_error" in conjunction with custom error map.`);
  }
  if (errorMap22)
    return { errorMap: errorMap22, description };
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
var ZodType2 = class {
  get description() {
    return this._def.description;
  }
  _getType(input) {
    return getParsedType2(input.data);
  }
  _getOrReturnCtx(input, ctx) {
    return ctx || {
      common: input.parent.common,
      data: input.data,
      parsedType: getParsedType2(input.data),
      schemaErrorMap: this._def.errorMap,
      path: input.path,
      parent: input.parent
    };
  }
  _processInputParams(input) {
    return {
      status: new ParseStatus2(),
      ctx: {
        common: input.parent.common,
        data: input.data,
        parsedType: getParsedType2(input.data),
        schemaErrorMap: this._def.errorMap,
        path: input.path,
        parent: input.parent
      }
    };
  }
  _parseSync(input) {
    const result = this._parse(input);
    if (isAsync2(result)) {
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
      parsedType: getParsedType2(data)
    };
    const result = this._parseSync({ data, path: ctx.path, parent: ctx });
    return handleResult2(ctx, result);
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
      parsedType: getParsedType2(data)
    };
    if (!this["~standard"].async) {
      try {
        const result = this._parseSync({ data, path: [], parent: ctx });
        return isValid2(result) ? {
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
    return this._parseAsync({ data, path: [], parent: ctx }).then((result) => isValid2(result) ? {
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
      parsedType: getParsedType2(data)
    };
    const maybeAsyncResult = this._parse({ data, path: ctx.path, parent: ctx });
    const result = await (isAsync2(maybeAsyncResult) ? maybeAsyncResult : Promise.resolve(maybeAsyncResult));
    return handleResult2(ctx, result);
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
        code: ZodIssueCode2.custom,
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
    return new ZodEffects2({
      schema: this,
      typeName: ZodFirstPartyTypeKind2.ZodEffects,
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
    return ZodOptional2.create(this, this._def);
  }
  nullable() {
    return ZodNullable2.create(this, this._def);
  }
  nullish() {
    return this.nullable().optional();
  }
  array() {
    return ZodArray2.create(this);
  }
  promise() {
    return ZodPromise2.create(this, this._def);
  }
  or(option) {
    return ZodUnion2.create([this, option], this._def);
  }
  and(incoming) {
    return ZodIntersection2.create(this, incoming, this._def);
  }
  transform(transform) {
    return new ZodEffects2({
      ...processCreateParams2(this._def),
      schema: this,
      typeName: ZodFirstPartyTypeKind2.ZodEffects,
      effect: { type: "transform", transform }
    });
  }
  default(def) {
    const defaultValueFunc = typeof def === "function" ? def : () => def;
    return new ZodDefault2({
      ...processCreateParams2(this._def),
      innerType: this,
      defaultValue: defaultValueFunc,
      typeName: ZodFirstPartyTypeKind2.ZodDefault
    });
  }
  brand() {
    return new ZodBranded2({
      typeName: ZodFirstPartyTypeKind2.ZodBranded,
      type: this,
      ...processCreateParams2(this._def)
    });
  }
  catch(def) {
    const catchValueFunc = typeof def === "function" ? def : () => def;
    return new ZodCatch2({
      ...processCreateParams2(this._def),
      innerType: this,
      catchValue: catchValueFunc,
      typeName: ZodFirstPartyTypeKind2.ZodCatch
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
    return ZodPipeline2.create(this, target);
  }
  readonly() {
    return ZodReadonly2.create(this);
  }
  isOptional() {
    return this.safeParse(void 0).success;
  }
  isNullable() {
    return this.safeParse(null).success;
  }
};
var cuidRegex2 = /^c[^\s-]{8,}$/i;
var cuid2Regex2 = /^[0-9a-z]+$/;
var ulidRegex2 = /^[0-9A-HJKMNP-TV-Z]{26}$/i;
var uuidRegex2 = /^[0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12}$/i;
var nanoidRegex2 = /^[a-z0-9_-]{21}$/i;
var jwtRegex2 = /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]*$/;
var durationRegex2 = /^[-+]?P(?!$)(?:(?:[-+]?\d+Y)|(?:[-+]?\d+[.,]\d+Y$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:(?:[-+]?\d+W)|(?:[-+]?\d+[.,]\d+W$))?(?:(?:[-+]?\d+D)|(?:[-+]?\d+[.,]\d+D$))?(?:T(?=[\d+-])(?:(?:[-+]?\d+H)|(?:[-+]?\d+[.,]\d+H$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:[-+]?\d+(?:[.,]\d+)?S)?)??$/;
var emailRegex2 = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i;
var _emojiRegex2 = `^(\\p{Extended_Pictographic}|\\p{Emoji_Component})+$`;
var emojiRegex2;
var ipv4Regex2 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv4CidrRegex2 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/(3[0-2]|[12]?[0-9])$/;
var ipv6Regex2 = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))$/;
var ipv6CidrRegex2 = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64Regex2 = /^([0-9a-zA-Z+/]{4})*(([0-9a-zA-Z+/]{2}==)|([0-9a-zA-Z+/]{3}=))?$/;
var base64urlRegex2 = /^([0-9a-zA-Z-_]{4})*(([0-9a-zA-Z-_]{2}(==)?)|([0-9a-zA-Z-_]{3}(=)?))?$/;
var dateRegexSource2 = `((\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-((0[13578]|1[02])-(0[1-9]|[12]\\d|3[01])|(0[469]|11)-(0[1-9]|[12]\\d|30)|(02)-(0[1-9]|1\\d|2[0-8])))`;
var dateRegex2 = new RegExp(`^${dateRegexSource2}$`);
function timeRegexSource2(args) {
  let secondsRegexSource = `[0-5]\\d`;
  if (args.precision) {
    secondsRegexSource = `${secondsRegexSource}\\.\\d{${args.precision}}`;
  } else if (args.precision == null) {
    secondsRegexSource = `${secondsRegexSource}(\\.\\d+)?`;
  }
  const secondsQuantifier = args.precision ? "+" : "?";
  return `([01]\\d|2[0-3]):[0-5]\\d(:${secondsRegexSource})${secondsQuantifier}`;
}
function timeRegex2(args) {
  return new RegExp(`^${timeRegexSource2(args)}$`);
}
function datetimeRegex2(args) {
  let regex = `${dateRegexSource2}T${timeRegexSource2(args)}`;
  const opts = [];
  opts.push(args.local ? `Z?` : `Z`);
  if (args.offset)
    opts.push(`([+-]\\d{2}:?\\d{2})`);
  regex = `${regex}(${opts.join("|")})`;
  return new RegExp(`^${regex}$`);
}
function isValidIP2(ip, version) {
  if ((version === "v4" || !version) && ipv4Regex2.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6Regex2.test(ip)) {
    return true;
  }
  return false;
}
function isValidJWT2(jwt, alg) {
  if (!jwtRegex2.test(jwt))
    return false;
  try {
    const [header] = jwt.split(".");
    if (!header)
      return false;
    const base6422 = header.replace(/-/g, "+").replace(/_/g, "/").padEnd(header.length + (4 - header.length % 4) % 4, "=");
    const decoded = JSON.parse(atob(base6422));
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
function isValidCidr2(ip, version) {
  if ((version === "v4" || !version) && ipv4CidrRegex2.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6CidrRegex2.test(ip)) {
    return true;
  }
  return false;
}
var ZodString2 = class _ZodString2 extends ZodType2 {
  _parse(input) {
    if (this._def.coerce) {
      input.data = String(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType2.string) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext2(ctx2, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.string,
        received: ctx2.parsedType
      });
      return INVALID2;
    }
    const status = new ParseStatus2();
    let ctx = void 0;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        if (input.data.length < check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.too_small,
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
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.too_big,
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
            addIssueToContext2(ctx, {
              code: ZodIssueCode2.too_big,
              maximum: check.value,
              type: "string",
              inclusive: true,
              exact: true,
              message: check.message
            });
          } else if (tooSmall) {
            addIssueToContext2(ctx, {
              code: ZodIssueCode2.too_small,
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
        if (!emailRegex2.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "email",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "emoji") {
        if (!emojiRegex2) {
          emojiRegex2 = new RegExp(_emojiRegex2, "u");
        }
        if (!emojiRegex2.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "emoji",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "uuid") {
        if (!uuidRegex2.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "uuid",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "nanoid") {
        if (!nanoidRegex2.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "nanoid",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid") {
        if (!cuidRegex2.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "cuid",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid2") {
        if (!cuid2Regex2.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "cuid2",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ulid") {
        if (!ulidRegex2.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "ulid",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "url") {
        try {
          new URL(input.data);
        } catch {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "url",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "regex") {
        check.regex.lastIndex = 0;
        const testResult = check.regex.test(input.data);
        if (!testResult) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "regex",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "trim") {
        input.data = input.data.trim();
      } else if (check.kind === "includes") {
        if (!input.data.includes(check.value, check.position)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.invalid_string,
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
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.invalid_string,
            validation: { startsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "endsWith") {
        if (!input.data.endsWith(check.value)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.invalid_string,
            validation: { endsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "datetime") {
        const regex = datetimeRegex2(check);
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.invalid_string,
            validation: "datetime",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "date") {
        const regex = dateRegex2;
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.invalid_string,
            validation: "date",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "time") {
        const regex = timeRegex2(check);
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.invalid_string,
            validation: "time",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "duration") {
        if (!durationRegex2.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "duration",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ip") {
        if (!isValidIP2(input.data, check.version)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "ip",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "jwt") {
        if (!isValidJWT2(input.data, check.alg)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "jwt",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cidr") {
        if (!isValidCidr2(input.data, check.version)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "cidr",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64") {
        if (!base64Regex2.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "base64",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64url") {
        if (!base64urlRegex2.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            validation: "base64url",
            code: ZodIssueCode2.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util2.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  _regex(regex, validation, message) {
    return this.refinement((data) => regex.test(data), {
      validation,
      code: ZodIssueCode2.invalid_string,
      ...errorUtil2.errToObj(message)
    });
  }
  _addCheck(check) {
    return new _ZodString2({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  email(message) {
    return this._addCheck({ kind: "email", ...errorUtil2.errToObj(message) });
  }
  url(message) {
    return this._addCheck({ kind: "url", ...errorUtil2.errToObj(message) });
  }
  emoji(message) {
    return this._addCheck({ kind: "emoji", ...errorUtil2.errToObj(message) });
  }
  uuid(message) {
    return this._addCheck({ kind: "uuid", ...errorUtil2.errToObj(message) });
  }
  nanoid(message) {
    return this._addCheck({ kind: "nanoid", ...errorUtil2.errToObj(message) });
  }
  cuid(message) {
    return this._addCheck({ kind: "cuid", ...errorUtil2.errToObj(message) });
  }
  cuid2(message) {
    return this._addCheck({ kind: "cuid2", ...errorUtil2.errToObj(message) });
  }
  ulid(message) {
    return this._addCheck({ kind: "ulid", ...errorUtil2.errToObj(message) });
  }
  base64(message) {
    return this._addCheck({ kind: "base64", ...errorUtil2.errToObj(message) });
  }
  base64url(message) {
    return this._addCheck({
      kind: "base64url",
      ...errorUtil2.errToObj(message)
    });
  }
  jwt(options) {
    return this._addCheck({ kind: "jwt", ...errorUtil2.errToObj(options) });
  }
  ip(options) {
    return this._addCheck({ kind: "ip", ...errorUtil2.errToObj(options) });
  }
  cidr(options) {
    return this._addCheck({ kind: "cidr", ...errorUtil2.errToObj(options) });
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
      ...errorUtil2.errToObj(options?.message)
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
      ...errorUtil2.errToObj(options?.message)
    });
  }
  duration(message) {
    return this._addCheck({ kind: "duration", ...errorUtil2.errToObj(message) });
  }
  regex(regex, message) {
    return this._addCheck({
      kind: "regex",
      regex,
      ...errorUtil2.errToObj(message)
    });
  }
  includes(value, options) {
    return this._addCheck({
      kind: "includes",
      value,
      position: options?.position,
      ...errorUtil2.errToObj(options?.message)
    });
  }
  startsWith(value, message) {
    return this._addCheck({
      kind: "startsWith",
      value,
      ...errorUtil2.errToObj(message)
    });
  }
  endsWith(value, message) {
    return this._addCheck({
      kind: "endsWith",
      value,
      ...errorUtil2.errToObj(message)
    });
  }
  min(minLength, message) {
    return this._addCheck({
      kind: "min",
      value: minLength,
      ...errorUtil2.errToObj(message)
    });
  }
  max(maxLength, message) {
    return this._addCheck({
      kind: "max",
      value: maxLength,
      ...errorUtil2.errToObj(message)
    });
  }
  length(len, message) {
    return this._addCheck({
      kind: "length",
      value: len,
      ...errorUtil2.errToObj(message)
    });
  }
  /**
   * Equivalent to `.min(1)`
   */
  nonempty(message) {
    return this.min(1, errorUtil2.errToObj(message));
  }
  trim() {
    return new _ZodString2({
      ...this._def,
      checks: [...this._def.checks, { kind: "trim" }]
    });
  }
  toLowerCase() {
    return new _ZodString2({
      ...this._def,
      checks: [...this._def.checks, { kind: "toLowerCase" }]
    });
  }
  toUpperCase() {
    return new _ZodString2({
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
ZodString2.create = (params) => {
  return new ZodString2({
    checks: [],
    typeName: ZodFirstPartyTypeKind2.ZodString,
    coerce: params?.coerce ?? false,
    ...processCreateParams2(params)
  });
};
function floatSafeRemainder2(val, step) {
  const valDecCount = (val.toString().split(".")[1] || "").length;
  const stepDecCount = (step.toString().split(".")[1] || "").length;
  const decCount = valDecCount > stepDecCount ? valDecCount : stepDecCount;
  const valInt = Number.parseInt(val.toFixed(decCount).replace(".", ""));
  const stepInt = Number.parseInt(step.toFixed(decCount).replace(".", ""));
  return valInt % stepInt / 10 ** decCount;
}
var ZodNumber2 = class _ZodNumber2 extends ZodType2 {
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
    if (parsedType !== ZodParsedType2.number) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext2(ctx2, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.number,
        received: ctx2.parsedType
      });
      return INVALID2;
    }
    let ctx = void 0;
    const status = new ParseStatus2();
    for (const check of this._def.checks) {
      if (check.kind === "int") {
        if (!util2.isInteger(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.invalid_type,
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
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.too_small,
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
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.too_big,
            maximum: check.value,
            type: "number",
            inclusive: check.inclusive,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "multipleOf") {
        if (floatSafeRemainder2(input.data, check.value) !== 0) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.not_multiple_of,
            multipleOf: check.value,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "finite") {
        if (!Number.isFinite(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.not_finite,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util2.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  gte(value, message) {
    return this.setLimit("min", value, true, errorUtil2.toString(message));
  }
  gt(value, message) {
    return this.setLimit("min", value, false, errorUtil2.toString(message));
  }
  lte(value, message) {
    return this.setLimit("max", value, true, errorUtil2.toString(message));
  }
  lt(value, message) {
    return this.setLimit("max", value, false, errorUtil2.toString(message));
  }
  setLimit(kind, value, inclusive, message) {
    return new _ZodNumber2({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil2.toString(message)
        }
      ]
    });
  }
  _addCheck(check) {
    return new _ZodNumber2({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  int(message) {
    return this._addCheck({
      kind: "int",
      message: errorUtil2.toString(message)
    });
  }
  positive(message) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: false,
      message: errorUtil2.toString(message)
    });
  }
  negative(message) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: false,
      message: errorUtil2.toString(message)
    });
  }
  nonpositive(message) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: true,
      message: errorUtil2.toString(message)
    });
  }
  nonnegative(message) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: true,
      message: errorUtil2.toString(message)
    });
  }
  multipleOf(value, message) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil2.toString(message)
    });
  }
  finite(message) {
    return this._addCheck({
      kind: "finite",
      message: errorUtil2.toString(message)
    });
  }
  safe(message) {
    return this._addCheck({
      kind: "min",
      inclusive: true,
      value: Number.MIN_SAFE_INTEGER,
      message: errorUtil2.toString(message)
    })._addCheck({
      kind: "max",
      inclusive: true,
      value: Number.MAX_SAFE_INTEGER,
      message: errorUtil2.toString(message)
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
    return !!this._def.checks.find((ch) => ch.kind === "int" || ch.kind === "multipleOf" && util2.isInteger(ch.value));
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
ZodNumber2.create = (params) => {
  return new ZodNumber2({
    checks: [],
    typeName: ZodFirstPartyTypeKind2.ZodNumber,
    coerce: params?.coerce || false,
    ...processCreateParams2(params)
  });
};
var ZodBigInt2 = class _ZodBigInt2 extends ZodType2 {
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
    if (parsedType !== ZodParsedType2.bigint) {
      return this._getInvalidInput(input);
    }
    let ctx = void 0;
    const status = new ParseStatus2();
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        const tooSmall = check.inclusive ? input.data < check.value : input.data <= check.value;
        if (tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.too_small,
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
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.too_big,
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
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.not_multiple_of,
            multipleOf: check.value,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util2.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  _getInvalidInput(input) {
    const ctx = this._getOrReturnCtx(input);
    addIssueToContext2(ctx, {
      code: ZodIssueCode2.invalid_type,
      expected: ZodParsedType2.bigint,
      received: ctx.parsedType
    });
    return INVALID2;
  }
  gte(value, message) {
    return this.setLimit("min", value, true, errorUtil2.toString(message));
  }
  gt(value, message) {
    return this.setLimit("min", value, false, errorUtil2.toString(message));
  }
  lte(value, message) {
    return this.setLimit("max", value, true, errorUtil2.toString(message));
  }
  lt(value, message) {
    return this.setLimit("max", value, false, errorUtil2.toString(message));
  }
  setLimit(kind, value, inclusive, message) {
    return new _ZodBigInt2({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil2.toString(message)
        }
      ]
    });
  }
  _addCheck(check) {
    return new _ZodBigInt2({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  positive(message) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil2.toString(message)
    });
  }
  negative(message) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil2.toString(message)
    });
  }
  nonpositive(message) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil2.toString(message)
    });
  }
  nonnegative(message) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil2.toString(message)
    });
  }
  multipleOf(value, message) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil2.toString(message)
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
ZodBigInt2.create = (params) => {
  return new ZodBigInt2({
    checks: [],
    typeName: ZodFirstPartyTypeKind2.ZodBigInt,
    coerce: params?.coerce ?? false,
    ...processCreateParams2(params)
  });
};
var ZodBoolean2 = class extends ZodType2 {
  _parse(input) {
    if (this._def.coerce) {
      input.data = Boolean(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType2.boolean) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.boolean,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    return OK2(input.data);
  }
};
ZodBoolean2.create = (params) => {
  return new ZodBoolean2({
    typeName: ZodFirstPartyTypeKind2.ZodBoolean,
    coerce: params?.coerce || false,
    ...processCreateParams2(params)
  });
};
var ZodDate2 = class _ZodDate2 extends ZodType2 {
  _parse(input) {
    if (this._def.coerce) {
      input.data = new Date(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType2.date) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext2(ctx2, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.date,
        received: ctx2.parsedType
      });
      return INVALID2;
    }
    if (Number.isNaN(input.data.getTime())) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext2(ctx2, {
        code: ZodIssueCode2.invalid_date
      });
      return INVALID2;
    }
    const status = new ParseStatus2();
    let ctx = void 0;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        if (input.data.getTime() < check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.too_small,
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
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.too_big,
            message: check.message,
            inclusive: true,
            exact: false,
            maximum: check.value,
            type: "date"
          });
          status.dirty();
        }
      } else {
        util2.assertNever(check);
      }
    }
    return {
      status: status.value,
      value: new Date(input.data.getTime())
    };
  }
  _addCheck(check) {
    return new _ZodDate2({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  min(minDate, message) {
    return this._addCheck({
      kind: "min",
      value: minDate.getTime(),
      message: errorUtil2.toString(message)
    });
  }
  max(maxDate, message) {
    return this._addCheck({
      kind: "max",
      value: maxDate.getTime(),
      message: errorUtil2.toString(message)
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
ZodDate2.create = (params) => {
  return new ZodDate2({
    checks: [],
    coerce: params?.coerce || false,
    typeName: ZodFirstPartyTypeKind2.ZodDate,
    ...processCreateParams2(params)
  });
};
var ZodSymbol2 = class extends ZodType2 {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType2.symbol) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.symbol,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    return OK2(input.data);
  }
};
ZodSymbol2.create = (params) => {
  return new ZodSymbol2({
    typeName: ZodFirstPartyTypeKind2.ZodSymbol,
    ...processCreateParams2(params)
  });
};
var ZodUndefined2 = class extends ZodType2 {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType2.undefined) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.undefined,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    return OK2(input.data);
  }
};
ZodUndefined2.create = (params) => {
  return new ZodUndefined2({
    typeName: ZodFirstPartyTypeKind2.ZodUndefined,
    ...processCreateParams2(params)
  });
};
var ZodNull2 = class extends ZodType2 {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType2.null) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.null,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    return OK2(input.data);
  }
};
ZodNull2.create = (params) => {
  return new ZodNull2({
    typeName: ZodFirstPartyTypeKind2.ZodNull,
    ...processCreateParams2(params)
  });
};
var ZodAny2 = class extends ZodType2 {
  constructor() {
    super(...arguments);
    this._any = true;
  }
  _parse(input) {
    return OK2(input.data);
  }
};
ZodAny2.create = (params) => {
  return new ZodAny2({
    typeName: ZodFirstPartyTypeKind2.ZodAny,
    ...processCreateParams2(params)
  });
};
var ZodUnknown2 = class extends ZodType2 {
  constructor() {
    super(...arguments);
    this._unknown = true;
  }
  _parse(input) {
    return OK2(input.data);
  }
};
ZodUnknown2.create = (params) => {
  return new ZodUnknown2({
    typeName: ZodFirstPartyTypeKind2.ZodUnknown,
    ...processCreateParams2(params)
  });
};
var ZodNever2 = class extends ZodType2 {
  _parse(input) {
    const ctx = this._getOrReturnCtx(input);
    addIssueToContext2(ctx, {
      code: ZodIssueCode2.invalid_type,
      expected: ZodParsedType2.never,
      received: ctx.parsedType
    });
    return INVALID2;
  }
};
ZodNever2.create = (params) => {
  return new ZodNever2({
    typeName: ZodFirstPartyTypeKind2.ZodNever,
    ...processCreateParams2(params)
  });
};
var ZodVoid2 = class extends ZodType2 {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType2.undefined) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.void,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    return OK2(input.data);
  }
};
ZodVoid2.create = (params) => {
  return new ZodVoid2({
    typeName: ZodFirstPartyTypeKind2.ZodVoid,
    ...processCreateParams2(params)
  });
};
var ZodArray2 = class _ZodArray2 extends ZodType2 {
  _parse(input) {
    const { ctx, status } = this._processInputParams(input);
    const def = this._def;
    if (ctx.parsedType !== ZodParsedType2.array) {
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.array,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    if (def.exactLength !== null) {
      const tooBig = ctx.data.length > def.exactLength.value;
      const tooSmall = ctx.data.length < def.exactLength.value;
      if (tooBig || tooSmall) {
        addIssueToContext2(ctx, {
          code: tooBig ? ZodIssueCode2.too_big : ZodIssueCode2.too_small,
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
        addIssueToContext2(ctx, {
          code: ZodIssueCode2.too_small,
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
        addIssueToContext2(ctx, {
          code: ZodIssueCode2.too_big,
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
        return def.type._parseAsync(new ParseInputLazyPath2(ctx, item, ctx.path, i));
      })).then((result2) => {
        return ParseStatus2.mergeArray(status, result2);
      });
    }
    const result = [...ctx.data].map((item, i) => {
      return def.type._parseSync(new ParseInputLazyPath2(ctx, item, ctx.path, i));
    });
    return ParseStatus2.mergeArray(status, result);
  }
  get element() {
    return this._def.type;
  }
  min(minLength, message) {
    return new _ZodArray2({
      ...this._def,
      minLength: { value: minLength, message: errorUtil2.toString(message) }
    });
  }
  max(maxLength, message) {
    return new _ZodArray2({
      ...this._def,
      maxLength: { value: maxLength, message: errorUtil2.toString(message) }
    });
  }
  length(len, message) {
    return new _ZodArray2({
      ...this._def,
      exactLength: { value: len, message: errorUtil2.toString(message) }
    });
  }
  nonempty(message) {
    return this.min(1, message);
  }
};
ZodArray2.create = (schema, params) => {
  return new ZodArray2({
    type: schema,
    minLength: null,
    maxLength: null,
    exactLength: null,
    typeName: ZodFirstPartyTypeKind2.ZodArray,
    ...processCreateParams2(params)
  });
};
function deepPartialify2(schema) {
  if (schema instanceof ZodObject2) {
    const newShape = {};
    for (const key in schema.shape) {
      const fieldSchema = schema.shape[key];
      newShape[key] = ZodOptional2.create(deepPartialify2(fieldSchema));
    }
    return new ZodObject2({
      ...schema._def,
      shape: () => newShape
    });
  } else if (schema instanceof ZodArray2) {
    return new ZodArray2({
      ...schema._def,
      type: deepPartialify2(schema.element)
    });
  } else if (schema instanceof ZodOptional2) {
    return ZodOptional2.create(deepPartialify2(schema.unwrap()));
  } else if (schema instanceof ZodNullable2) {
    return ZodNullable2.create(deepPartialify2(schema.unwrap()));
  } else if (schema instanceof ZodTuple2) {
    return ZodTuple2.create(schema.items.map((item) => deepPartialify2(item)));
  } else {
    return schema;
  }
}
var ZodObject2 = class _ZodObject2 extends ZodType2 {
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
    const keys = util2.objectKeys(shape);
    this._cached = { shape, keys };
    return this._cached;
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType2.object) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext2(ctx2, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.object,
        received: ctx2.parsedType
      });
      return INVALID2;
    }
    const { status, ctx } = this._processInputParams(input);
    const { shape, keys: shapeKeys } = this._getCached();
    const extraKeys = [];
    if (!(this._def.catchall instanceof ZodNever2 && this._def.unknownKeys === "strip")) {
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
        value: keyValidator._parse(new ParseInputLazyPath2(ctx, value, ctx.path, key)),
        alwaysSet: key in ctx.data
      });
    }
    if (this._def.catchall instanceof ZodNever2) {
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
          addIssueToContext2(ctx, {
            code: ZodIssueCode2.unrecognized_keys,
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
            new ParseInputLazyPath2(ctx, value, ctx.path, key)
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
        return ParseStatus2.mergeObjectSync(status, syncPairs);
      });
    } else {
      return ParseStatus2.mergeObjectSync(status, pairs);
    }
  }
  get shape() {
    return this._def.shape();
  }
  strict(message) {
    errorUtil2.errToObj;
    return new _ZodObject2({
      ...this._def,
      unknownKeys: "strict",
      ...message !== void 0 ? {
        errorMap: (issue, ctx) => {
          const defaultError = this._def.errorMap?.(issue, ctx).message ?? ctx.defaultError;
          if (issue.code === "unrecognized_keys")
            return {
              message: errorUtil2.errToObj(message).message ?? defaultError
            };
          return {
            message: defaultError
          };
        }
      } : {}
    });
  }
  strip() {
    return new _ZodObject2({
      ...this._def,
      unknownKeys: "strip"
    });
  }
  passthrough() {
    return new _ZodObject2({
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
    return new _ZodObject2({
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
    const merged = new _ZodObject2({
      unknownKeys: merging._def.unknownKeys,
      catchall: merging._def.catchall,
      shape: () => ({
        ...this._def.shape(),
        ...merging._def.shape()
      }),
      typeName: ZodFirstPartyTypeKind2.ZodObject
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
    return new _ZodObject2({
      ...this._def,
      catchall: index
    });
  }
  pick(mask) {
    const shape = {};
    for (const key of util2.objectKeys(mask)) {
      if (mask[key] && this.shape[key]) {
        shape[key] = this.shape[key];
      }
    }
    return new _ZodObject2({
      ...this._def,
      shape: () => shape
    });
  }
  omit(mask) {
    const shape = {};
    for (const key of util2.objectKeys(this.shape)) {
      if (!mask[key]) {
        shape[key] = this.shape[key];
      }
    }
    return new _ZodObject2({
      ...this._def,
      shape: () => shape
    });
  }
  /**
   * @deprecated
   */
  deepPartial() {
    return deepPartialify2(this);
  }
  partial(mask) {
    const newShape = {};
    for (const key of util2.objectKeys(this.shape)) {
      const fieldSchema = this.shape[key];
      if (mask && !mask[key]) {
        newShape[key] = fieldSchema;
      } else {
        newShape[key] = fieldSchema.optional();
      }
    }
    return new _ZodObject2({
      ...this._def,
      shape: () => newShape
    });
  }
  required(mask) {
    const newShape = {};
    for (const key of util2.objectKeys(this.shape)) {
      if (mask && !mask[key]) {
        newShape[key] = this.shape[key];
      } else {
        const fieldSchema = this.shape[key];
        let newField = fieldSchema;
        while (newField instanceof ZodOptional2) {
          newField = newField._def.innerType;
        }
        newShape[key] = newField;
      }
    }
    return new _ZodObject2({
      ...this._def,
      shape: () => newShape
    });
  }
  keyof() {
    return createZodEnum2(util2.objectKeys(this.shape));
  }
};
ZodObject2.create = (shape, params) => {
  return new ZodObject2({
    shape: () => shape,
    unknownKeys: "strip",
    catchall: ZodNever2.create(),
    typeName: ZodFirstPartyTypeKind2.ZodObject,
    ...processCreateParams2(params)
  });
};
ZodObject2.strictCreate = (shape, params) => {
  return new ZodObject2({
    shape: () => shape,
    unknownKeys: "strict",
    catchall: ZodNever2.create(),
    typeName: ZodFirstPartyTypeKind2.ZodObject,
    ...processCreateParams2(params)
  });
};
ZodObject2.lazycreate = (shape, params) => {
  return new ZodObject2({
    shape,
    unknownKeys: "strip",
    catchall: ZodNever2.create(),
    typeName: ZodFirstPartyTypeKind2.ZodObject,
    ...processCreateParams2(params)
  });
};
var ZodUnion2 = class extends ZodType2 {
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
      const unionErrors = results.map((result) => new ZodError2(result.ctx.common.issues));
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_union,
        unionErrors
      });
      return INVALID2;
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
      const unionErrors = issues.map((issues2) => new ZodError2(issues2));
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_union,
        unionErrors
      });
      return INVALID2;
    }
  }
  get options() {
    return this._def.options;
  }
};
ZodUnion2.create = (types, params) => {
  return new ZodUnion2({
    options: types,
    typeName: ZodFirstPartyTypeKind2.ZodUnion,
    ...processCreateParams2(params)
  });
};
var getDiscriminator2 = (type) => {
  if (type instanceof ZodLazy2) {
    return getDiscriminator2(type.schema);
  } else if (type instanceof ZodEffects2) {
    return getDiscriminator2(type.innerType());
  } else if (type instanceof ZodLiteral2) {
    return [type.value];
  } else if (type instanceof ZodEnum2) {
    return type.options;
  } else if (type instanceof ZodNativeEnum2) {
    return util2.objectValues(type.enum);
  } else if (type instanceof ZodDefault2) {
    return getDiscriminator2(type._def.innerType);
  } else if (type instanceof ZodUndefined2) {
    return [void 0];
  } else if (type instanceof ZodNull2) {
    return [null];
  } else if (type instanceof ZodOptional2) {
    return [void 0, ...getDiscriminator2(type.unwrap())];
  } else if (type instanceof ZodNullable2) {
    return [null, ...getDiscriminator2(type.unwrap())];
  } else if (type instanceof ZodBranded2) {
    return getDiscriminator2(type.unwrap());
  } else if (type instanceof ZodReadonly2) {
    return getDiscriminator2(type.unwrap());
  } else if (type instanceof ZodCatch2) {
    return getDiscriminator2(type._def.innerType);
  } else {
    return [];
  }
};
var ZodDiscriminatedUnion2 = class _ZodDiscriminatedUnion2 extends ZodType2 {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType2.object) {
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.object,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    const discriminator = this.discriminator;
    const discriminatorValue = ctx.data[discriminator];
    const option = this.optionsMap.get(discriminatorValue);
    if (!option) {
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_union_discriminator,
        options: Array.from(this.optionsMap.keys()),
        path: [discriminator]
      });
      return INVALID2;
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
      const discriminatorValues = getDiscriminator2(type.shape[discriminator]);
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
    return new _ZodDiscriminatedUnion2({
      typeName: ZodFirstPartyTypeKind2.ZodDiscriminatedUnion,
      discriminator,
      options,
      optionsMap,
      ...processCreateParams2(params)
    });
  }
};
function mergeValues2(a, b) {
  const aType = getParsedType2(a);
  const bType = getParsedType2(b);
  if (a === b) {
    return { valid: true, data: a };
  } else if (aType === ZodParsedType2.object && bType === ZodParsedType2.object) {
    const bKeys = util2.objectKeys(b);
    const sharedKeys = util2.objectKeys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    for (const key of sharedKeys) {
      const sharedValue = mergeValues2(a[key], b[key]);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  } else if (aType === ZodParsedType2.array && bType === ZodParsedType2.array) {
    if (a.length !== b.length) {
      return { valid: false };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues2(itemA, itemB);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  } else if (aType === ZodParsedType2.date && bType === ZodParsedType2.date && +a === +b) {
    return { valid: true, data: a };
  } else {
    return { valid: false };
  }
}
var ZodIntersection2 = class extends ZodType2 {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    const handleParsed = (parsedLeft, parsedRight) => {
      if (isAborted2(parsedLeft) || isAborted2(parsedRight)) {
        return INVALID2;
      }
      const merged = mergeValues2(parsedLeft.value, parsedRight.value);
      if (!merged.valid) {
        addIssueToContext2(ctx, {
          code: ZodIssueCode2.invalid_intersection_types
        });
        return INVALID2;
      }
      if (isDirty2(parsedLeft) || isDirty2(parsedRight)) {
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
ZodIntersection2.create = (left, right, params) => {
  return new ZodIntersection2({
    left,
    right,
    typeName: ZodFirstPartyTypeKind2.ZodIntersection,
    ...processCreateParams2(params)
  });
};
var ZodTuple2 = class _ZodTuple2 extends ZodType2 {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType2.array) {
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.array,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    if (ctx.data.length < this._def.items.length) {
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.too_small,
        minimum: this._def.items.length,
        inclusive: true,
        exact: false,
        type: "array"
      });
      return INVALID2;
    }
    const rest = this._def.rest;
    if (!rest && ctx.data.length > this._def.items.length) {
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.too_big,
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
      return schema._parse(new ParseInputLazyPath2(ctx, item, ctx.path, itemIndex));
    }).filter((x) => !!x);
    if (ctx.common.async) {
      return Promise.all(items).then((results) => {
        return ParseStatus2.mergeArray(status, results);
      });
    } else {
      return ParseStatus2.mergeArray(status, items);
    }
  }
  get items() {
    return this._def.items;
  }
  rest(rest) {
    return new _ZodTuple2({
      ...this._def,
      rest
    });
  }
};
ZodTuple2.create = (schemas, params) => {
  if (!Array.isArray(schemas)) {
    throw new Error("You must pass an array of schemas to z.tuple([ ... ])");
  }
  return new ZodTuple2({
    items: schemas,
    typeName: ZodFirstPartyTypeKind2.ZodTuple,
    rest: null,
    ...processCreateParams2(params)
  });
};
var ZodRecord2 = class _ZodRecord2 extends ZodType2 {
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType2.object) {
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.object,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    const pairs = [];
    const keyType = this._def.keyType;
    const valueType = this._def.valueType;
    for (const key in ctx.data) {
      pairs.push({
        key: keyType._parse(new ParseInputLazyPath2(ctx, key, ctx.path, key)),
        value: valueType._parse(new ParseInputLazyPath2(ctx, ctx.data[key], ctx.path, key)),
        alwaysSet: key in ctx.data
      });
    }
    if (ctx.common.async) {
      return ParseStatus2.mergeObjectAsync(status, pairs);
    } else {
      return ParseStatus2.mergeObjectSync(status, pairs);
    }
  }
  get element() {
    return this._def.valueType;
  }
  static create(first, second, third) {
    if (second instanceof ZodType2) {
      return new _ZodRecord2({
        keyType: first,
        valueType: second,
        typeName: ZodFirstPartyTypeKind2.ZodRecord,
        ...processCreateParams2(third)
      });
    }
    return new _ZodRecord2({
      keyType: ZodString2.create(),
      valueType: first,
      typeName: ZodFirstPartyTypeKind2.ZodRecord,
      ...processCreateParams2(second)
    });
  }
};
var ZodMap2 = class extends ZodType2 {
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType2.map) {
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.map,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    const keyType = this._def.keyType;
    const valueType = this._def.valueType;
    const pairs = [...ctx.data.entries()].map(([key, value], index) => {
      return {
        key: keyType._parse(new ParseInputLazyPath2(ctx, key, ctx.path, [index, "key"])),
        value: valueType._parse(new ParseInputLazyPath2(ctx, value, ctx.path, [index, "value"]))
      };
    });
    if (ctx.common.async) {
      const finalMap = /* @__PURE__ */ new Map();
      return Promise.resolve().then(async () => {
        for (const pair of pairs) {
          const key = await pair.key;
          const value = await pair.value;
          if (key.status === "aborted" || value.status === "aborted") {
            return INVALID2;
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
          return INVALID2;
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
ZodMap2.create = (keyType, valueType, params) => {
  return new ZodMap2({
    valueType,
    keyType,
    typeName: ZodFirstPartyTypeKind2.ZodMap,
    ...processCreateParams2(params)
  });
};
var ZodSet2 = class _ZodSet2 extends ZodType2 {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType2.set) {
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.set,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    const def = this._def;
    if (def.minSize !== null) {
      if (ctx.data.size < def.minSize.value) {
        addIssueToContext2(ctx, {
          code: ZodIssueCode2.too_small,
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
        addIssueToContext2(ctx, {
          code: ZodIssueCode2.too_big,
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
          return INVALID2;
        if (element.status === "dirty")
          status.dirty();
        parsedSet.add(element.value);
      }
      return { status: status.value, value: parsedSet };
    }
    const elements = [...ctx.data.values()].map((item, i) => valueType._parse(new ParseInputLazyPath2(ctx, item, ctx.path, i)));
    if (ctx.common.async) {
      return Promise.all(elements).then((elements2) => finalizeSet(elements2));
    } else {
      return finalizeSet(elements);
    }
  }
  min(minSize, message) {
    return new _ZodSet2({
      ...this._def,
      minSize: { value: minSize, message: errorUtil2.toString(message) }
    });
  }
  max(maxSize, message) {
    return new _ZodSet2({
      ...this._def,
      maxSize: { value: maxSize, message: errorUtil2.toString(message) }
    });
  }
  size(size, message) {
    return this.min(size, message).max(size, message);
  }
  nonempty(message) {
    return this.min(1, message);
  }
};
ZodSet2.create = (valueType, params) => {
  return new ZodSet2({
    valueType,
    minSize: null,
    maxSize: null,
    typeName: ZodFirstPartyTypeKind2.ZodSet,
    ...processCreateParams2(params)
  });
};
var ZodFunction2 = class _ZodFunction2 extends ZodType2 {
  constructor() {
    super(...arguments);
    this.validate = this.implement;
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType2.function) {
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.function,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    function makeArgsIssue(args, error) {
      return makeIssue2({
        data: args,
        path: ctx.path,
        errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap2(), en_default2].filter((x) => !!x),
        issueData: {
          code: ZodIssueCode2.invalid_arguments,
          argumentsError: error
        }
      });
    }
    function makeReturnsIssue(returns, error) {
      return makeIssue2({
        data: returns,
        path: ctx.path,
        errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap2(), en_default2].filter((x) => !!x),
        issueData: {
          code: ZodIssueCode2.invalid_return_type,
          returnTypeError: error
        }
      });
    }
    const params = { errorMap: ctx.common.contextualErrorMap };
    const fn = ctx.data;
    if (this._def.returns instanceof ZodPromise2) {
      const me = this;
      return OK2(async function(...args) {
        const error = new ZodError2([]);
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
      return OK2(function(...args) {
        const parsedArgs = me._def.args.safeParse(args, params);
        if (!parsedArgs.success) {
          throw new ZodError2([makeArgsIssue(args, parsedArgs.error)]);
        }
        const result = Reflect.apply(fn, this, parsedArgs.data);
        const parsedReturns = me._def.returns.safeParse(result, params);
        if (!parsedReturns.success) {
          throw new ZodError2([makeReturnsIssue(result, parsedReturns.error)]);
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
    return new _ZodFunction2({
      ...this._def,
      args: ZodTuple2.create(items).rest(ZodUnknown2.create())
    });
  }
  returns(returnType) {
    return new _ZodFunction2({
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
    return new _ZodFunction2({
      args: args ? args : ZodTuple2.create([]).rest(ZodUnknown2.create()),
      returns: returns || ZodUnknown2.create(),
      typeName: ZodFirstPartyTypeKind2.ZodFunction,
      ...processCreateParams2(params)
    });
  }
};
var ZodLazy2 = class extends ZodType2 {
  get schema() {
    return this._def.getter();
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const lazySchema = this._def.getter();
    return lazySchema._parse({ data: ctx.data, path: ctx.path, parent: ctx });
  }
};
ZodLazy2.create = (getter, params) => {
  return new ZodLazy2({
    getter,
    typeName: ZodFirstPartyTypeKind2.ZodLazy,
    ...processCreateParams2(params)
  });
};
var ZodLiteral2 = class extends ZodType2 {
  _parse(input) {
    if (input.data !== this._def.value) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext2(ctx, {
        received: ctx.data,
        code: ZodIssueCode2.invalid_literal,
        expected: this._def.value
      });
      return INVALID2;
    }
    return { status: "valid", value: input.data };
  }
  get value() {
    return this._def.value;
  }
};
ZodLiteral2.create = (value, params) => {
  return new ZodLiteral2({
    value,
    typeName: ZodFirstPartyTypeKind2.ZodLiteral,
    ...processCreateParams2(params)
  });
};
function createZodEnum2(values, params) {
  return new ZodEnum2({
    values,
    typeName: ZodFirstPartyTypeKind2.ZodEnum,
    ...processCreateParams2(params)
  });
}
var ZodEnum2 = class _ZodEnum2 extends ZodType2 {
  _parse(input) {
    if (typeof input.data !== "string") {
      const ctx = this._getOrReturnCtx(input);
      const expectedValues = this._def.values;
      addIssueToContext2(ctx, {
        expected: util2.joinValues(expectedValues),
        received: ctx.parsedType,
        code: ZodIssueCode2.invalid_type
      });
      return INVALID2;
    }
    if (!this._cache) {
      this._cache = new Set(this._def.values);
    }
    if (!this._cache.has(input.data)) {
      const ctx = this._getOrReturnCtx(input);
      const expectedValues = this._def.values;
      addIssueToContext2(ctx, {
        received: ctx.data,
        code: ZodIssueCode2.invalid_enum_value,
        options: expectedValues
      });
      return INVALID2;
    }
    return OK2(input.data);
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
    return _ZodEnum2.create(values, {
      ...this._def,
      ...newDef
    });
  }
  exclude(values, newDef = this._def) {
    return _ZodEnum2.create(this.options.filter((opt) => !values.includes(opt)), {
      ...this._def,
      ...newDef
    });
  }
};
ZodEnum2.create = createZodEnum2;
var ZodNativeEnum2 = class extends ZodType2 {
  _parse(input) {
    const nativeEnumValues = util2.getValidEnumValues(this._def.values);
    const ctx = this._getOrReturnCtx(input);
    if (ctx.parsedType !== ZodParsedType2.string && ctx.parsedType !== ZodParsedType2.number) {
      const expectedValues = util2.objectValues(nativeEnumValues);
      addIssueToContext2(ctx, {
        expected: util2.joinValues(expectedValues),
        received: ctx.parsedType,
        code: ZodIssueCode2.invalid_type
      });
      return INVALID2;
    }
    if (!this._cache) {
      this._cache = new Set(util2.getValidEnumValues(this._def.values));
    }
    if (!this._cache.has(input.data)) {
      const expectedValues = util2.objectValues(nativeEnumValues);
      addIssueToContext2(ctx, {
        received: ctx.data,
        code: ZodIssueCode2.invalid_enum_value,
        options: expectedValues
      });
      return INVALID2;
    }
    return OK2(input.data);
  }
  get enum() {
    return this._def.values;
  }
};
ZodNativeEnum2.create = (values, params) => {
  return new ZodNativeEnum2({
    values,
    typeName: ZodFirstPartyTypeKind2.ZodNativeEnum,
    ...processCreateParams2(params)
  });
};
var ZodPromise2 = class extends ZodType2 {
  unwrap() {
    return this._def.type;
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType2.promise && ctx.common.async === false) {
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.promise,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    const promisified = ctx.parsedType === ZodParsedType2.promise ? ctx.data : Promise.resolve(ctx.data);
    return OK2(promisified.then((data) => {
      return this._def.type.parseAsync(data, {
        path: ctx.path,
        errorMap: ctx.common.contextualErrorMap
      });
    }));
  }
};
ZodPromise2.create = (schema, params) => {
  return new ZodPromise2({
    type: schema,
    typeName: ZodFirstPartyTypeKind2.ZodPromise,
    ...processCreateParams2(params)
  });
};
var ZodEffects2 = class extends ZodType2 {
  innerType() {
    return this._def.schema;
  }
  sourceType() {
    return this._def.schema._def.typeName === ZodFirstPartyTypeKind2.ZodEffects ? this._def.schema.sourceType() : this._def.schema;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    const effect = this._def.effect || null;
    const checkCtx = {
      addIssue: (arg) => {
        addIssueToContext2(ctx, arg);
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
            return INVALID2;
          const result = await this._def.schema._parseAsync({
            data: processed2,
            path: ctx.path,
            parent: ctx
          });
          if (result.status === "aborted")
            return INVALID2;
          if (result.status === "dirty")
            return DIRTY2(result.value);
          if (status.value === "dirty")
            return DIRTY2(result.value);
          return result;
        });
      } else {
        if (status.value === "aborted")
          return INVALID2;
        const result = this._def.schema._parseSync({
          data: processed,
          path: ctx.path,
          parent: ctx
        });
        if (result.status === "aborted")
          return INVALID2;
        if (result.status === "dirty")
          return DIRTY2(result.value);
        if (status.value === "dirty")
          return DIRTY2(result.value);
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
          return INVALID2;
        if (inner.status === "dirty")
          status.dirty();
        executeRefinement(inner.value);
        return { status: status.value, value: inner.value };
      } else {
        return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((inner) => {
          if (inner.status === "aborted")
            return INVALID2;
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
        const base33 = this._def.schema._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (!isValid2(base33))
          return INVALID2;
        const result = effect.transform(base33.value, checkCtx);
        if (result instanceof Promise) {
          throw new Error(`Asynchronous transform encountered during synchronous parse operation. Use .parseAsync instead.`);
        }
        return { status: status.value, value: result };
      } else {
        return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((base33) => {
          if (!isValid2(base33))
            return INVALID2;
          return Promise.resolve(effect.transform(base33.value, checkCtx)).then((result) => ({
            status: status.value,
            value: result
          }));
        });
      }
    }
    util2.assertNever(effect);
  }
};
ZodEffects2.create = (schema, effect, params) => {
  return new ZodEffects2({
    schema,
    typeName: ZodFirstPartyTypeKind2.ZodEffects,
    effect,
    ...processCreateParams2(params)
  });
};
ZodEffects2.createWithPreprocess = (preprocess, schema, params) => {
  return new ZodEffects2({
    schema,
    effect: { type: "preprocess", transform: preprocess },
    typeName: ZodFirstPartyTypeKind2.ZodEffects,
    ...processCreateParams2(params)
  });
};
var ZodOptional2 = class extends ZodType2 {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType === ZodParsedType2.undefined) {
      return OK2(void 0);
    }
    return this._def.innerType._parse(input);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodOptional2.create = (type, params) => {
  return new ZodOptional2({
    innerType: type,
    typeName: ZodFirstPartyTypeKind2.ZodOptional,
    ...processCreateParams2(params)
  });
};
var ZodNullable2 = class extends ZodType2 {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType === ZodParsedType2.null) {
      return OK2(null);
    }
    return this._def.innerType._parse(input);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodNullable2.create = (type, params) => {
  return new ZodNullable2({
    innerType: type,
    typeName: ZodFirstPartyTypeKind2.ZodNullable,
    ...processCreateParams2(params)
  });
};
var ZodDefault2 = class extends ZodType2 {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    let data = ctx.data;
    if (ctx.parsedType === ZodParsedType2.undefined) {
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
ZodDefault2.create = (type, params) => {
  return new ZodDefault2({
    innerType: type,
    typeName: ZodFirstPartyTypeKind2.ZodDefault,
    defaultValue: typeof params.default === "function" ? params.default : () => params.default,
    ...processCreateParams2(params)
  });
};
var ZodCatch2 = class extends ZodType2 {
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
    if (isAsync2(result)) {
      return result.then((result2) => {
        return {
          status: "valid",
          value: result2.status === "valid" ? result2.value : this._def.catchValue({
            get error() {
              return new ZodError2(newCtx.common.issues);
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
            return new ZodError2(newCtx.common.issues);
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
ZodCatch2.create = (type, params) => {
  return new ZodCatch2({
    innerType: type,
    typeName: ZodFirstPartyTypeKind2.ZodCatch,
    catchValue: typeof params.catch === "function" ? params.catch : () => params.catch,
    ...processCreateParams2(params)
  });
};
var ZodNaN2 = class extends ZodType2 {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType2.nan) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext2(ctx, {
        code: ZodIssueCode2.invalid_type,
        expected: ZodParsedType2.nan,
        received: ctx.parsedType
      });
      return INVALID2;
    }
    return { status: "valid", value: input.data };
  }
};
ZodNaN2.create = (params) => {
  return new ZodNaN2({
    typeName: ZodFirstPartyTypeKind2.ZodNaN,
    ...processCreateParams2(params)
  });
};
var BRAND2 = /* @__PURE__ */ Symbol("zod_brand");
var ZodBranded2 = class extends ZodType2 {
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
var ZodPipeline2 = class _ZodPipeline2 extends ZodType2 {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.common.async) {
      const handleAsync = async () => {
        const inResult = await this._def.in._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (inResult.status === "aborted")
          return INVALID2;
        if (inResult.status === "dirty") {
          status.dirty();
          return DIRTY2(inResult.value);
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
        return INVALID2;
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
    return new _ZodPipeline2({
      in: a,
      out: b,
      typeName: ZodFirstPartyTypeKind2.ZodPipeline
    });
  }
};
var ZodReadonly2 = class extends ZodType2 {
  _parse(input) {
    const result = this._def.innerType._parse(input);
    const freeze = (data) => {
      if (isValid2(data)) {
        data.value = Object.freeze(data.value);
      }
      return data;
    };
    return isAsync2(result) ? result.then((data) => freeze(data)) : freeze(result);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodReadonly2.create = (type, params) => {
  return new ZodReadonly2({
    innerType: type,
    typeName: ZodFirstPartyTypeKind2.ZodReadonly,
    ...processCreateParams2(params)
  });
};
function cleanParams2(params, data) {
  const p = typeof params === "function" ? params(data) : typeof params === "string" ? { message: params } : params;
  const p2 = typeof p === "string" ? { message: p } : p;
  return p2;
}
function custom2(check, _params = {}, fatal) {
  if (check)
    return ZodAny2.create().superRefine((data, ctx) => {
      const r = check(data);
      if (r instanceof Promise) {
        return r.then((r2) => {
          if (!r2) {
            const params = cleanParams2(_params, data);
            const _fatal = params.fatal ?? fatal ?? true;
            ctx.addIssue({ code: "custom", ...params, fatal: _fatal });
          }
        });
      }
      if (!r) {
        const params = cleanParams2(_params, data);
        const _fatal = params.fatal ?? fatal ?? true;
        ctx.addIssue({ code: "custom", ...params, fatal: _fatal });
      }
      return;
    });
  return ZodAny2.create();
}
var late2 = {
  object: ZodObject2.lazycreate
};
var ZodFirstPartyTypeKind2;
(function(ZodFirstPartyTypeKind22) {
  ZodFirstPartyTypeKind22["ZodString"] = "ZodString";
  ZodFirstPartyTypeKind22["ZodNumber"] = "ZodNumber";
  ZodFirstPartyTypeKind22["ZodNaN"] = "ZodNaN";
  ZodFirstPartyTypeKind22["ZodBigInt"] = "ZodBigInt";
  ZodFirstPartyTypeKind22["ZodBoolean"] = "ZodBoolean";
  ZodFirstPartyTypeKind22["ZodDate"] = "ZodDate";
  ZodFirstPartyTypeKind22["ZodSymbol"] = "ZodSymbol";
  ZodFirstPartyTypeKind22["ZodUndefined"] = "ZodUndefined";
  ZodFirstPartyTypeKind22["ZodNull"] = "ZodNull";
  ZodFirstPartyTypeKind22["ZodAny"] = "ZodAny";
  ZodFirstPartyTypeKind22["ZodUnknown"] = "ZodUnknown";
  ZodFirstPartyTypeKind22["ZodNever"] = "ZodNever";
  ZodFirstPartyTypeKind22["ZodVoid"] = "ZodVoid";
  ZodFirstPartyTypeKind22["ZodArray"] = "ZodArray";
  ZodFirstPartyTypeKind22["ZodObject"] = "ZodObject";
  ZodFirstPartyTypeKind22["ZodUnion"] = "ZodUnion";
  ZodFirstPartyTypeKind22["ZodDiscriminatedUnion"] = "ZodDiscriminatedUnion";
  ZodFirstPartyTypeKind22["ZodIntersection"] = "ZodIntersection";
  ZodFirstPartyTypeKind22["ZodTuple"] = "ZodTuple";
  ZodFirstPartyTypeKind22["ZodRecord"] = "ZodRecord";
  ZodFirstPartyTypeKind22["ZodMap"] = "ZodMap";
  ZodFirstPartyTypeKind22["ZodSet"] = "ZodSet";
  ZodFirstPartyTypeKind22["ZodFunction"] = "ZodFunction";
  ZodFirstPartyTypeKind22["ZodLazy"] = "ZodLazy";
  ZodFirstPartyTypeKind22["ZodLiteral"] = "ZodLiteral";
  ZodFirstPartyTypeKind22["ZodEnum"] = "ZodEnum";
  ZodFirstPartyTypeKind22["ZodEffects"] = "ZodEffects";
  ZodFirstPartyTypeKind22["ZodNativeEnum"] = "ZodNativeEnum";
  ZodFirstPartyTypeKind22["ZodOptional"] = "ZodOptional";
  ZodFirstPartyTypeKind22["ZodNullable"] = "ZodNullable";
  ZodFirstPartyTypeKind22["ZodDefault"] = "ZodDefault";
  ZodFirstPartyTypeKind22["ZodCatch"] = "ZodCatch";
  ZodFirstPartyTypeKind22["ZodPromise"] = "ZodPromise";
  ZodFirstPartyTypeKind22["ZodBranded"] = "ZodBranded";
  ZodFirstPartyTypeKind22["ZodPipeline"] = "ZodPipeline";
  ZodFirstPartyTypeKind22["ZodReadonly"] = "ZodReadonly";
})(ZodFirstPartyTypeKind2 || (ZodFirstPartyTypeKind2 = {}));
var instanceOfType2 = (cls, params = {
  message: `Input not instance of ${cls.name}`
}) => custom2((data) => data instanceof cls, params);
var stringType2 = ZodString2.create;
var numberType2 = ZodNumber2.create;
var nanType2 = ZodNaN2.create;
var bigIntType2 = ZodBigInt2.create;
var booleanType2 = ZodBoolean2.create;
var dateType2 = ZodDate2.create;
var symbolType2 = ZodSymbol2.create;
var undefinedType2 = ZodUndefined2.create;
var nullType2 = ZodNull2.create;
var anyType2 = ZodAny2.create;
var unknownType2 = ZodUnknown2.create;
var neverType2 = ZodNever2.create;
var voidType2 = ZodVoid2.create;
var arrayType2 = ZodArray2.create;
var objectType2 = ZodObject2.create;
var strictObjectType2 = ZodObject2.strictCreate;
var unionType2 = ZodUnion2.create;
var discriminatedUnionType2 = ZodDiscriminatedUnion2.create;
var intersectionType2 = ZodIntersection2.create;
var tupleType2 = ZodTuple2.create;
var recordType2 = ZodRecord2.create;
var mapType2 = ZodMap2.create;
var setType2 = ZodSet2.create;
var functionType2 = ZodFunction2.create;
var lazyType2 = ZodLazy2.create;
var literalType2 = ZodLiteral2.create;
var enumType2 = ZodEnum2.create;
var nativeEnumType2 = ZodNativeEnum2.create;
var promiseType2 = ZodPromise2.create;
var effectsType2 = ZodEffects2.create;
var optionalType2 = ZodOptional2.create;
var nullableType2 = ZodNullable2.create;
var preprocessType2 = ZodEffects2.createWithPreprocess;
var pipelineType2 = ZodPipeline2.create;
var ostring2 = () => stringType2().optional();
var onumber2 = () => numberType2().optional();
var oboolean2 = () => booleanType2().optional();
var coerce4 = {
  string: ((arg) => ZodString2.create({ ...arg, coerce: true })),
  number: ((arg) => ZodNumber2.create({ ...arg, coerce: true })),
  boolean: ((arg) => ZodBoolean2.create({
    ...arg,
    coerce: true
  })),
  bigint: ((arg) => ZodBigInt2.create({ ...arg, coerce: true })),
  date: ((arg) => ZodDate2.create({ ...arg, coerce: true }))
};
var NEVER2 = INVALID2;
var empty3 = new Uint8Array(0);
function equals4(aa, bb) {
  if (aa === bb) {
    return true;
  }
  if (aa.byteLength !== bb.byteLength) {
    return false;
  }
  for (let ii = 0; ii < aa.byteLength; ii++) {
    if (aa[ii] !== bb[ii]) {
      return false;
    }
  }
  return true;
}
function coerce22(o) {
  if (o instanceof Uint8Array && o.constructor.name === "Uint8Array") {
    return o;
  }
  if (o instanceof ArrayBuffer) {
    return new Uint8Array(o);
  }
  if (ArrayBuffer.isView(o)) {
    return new Uint8Array(o.buffer, o.byteOffset, o.byteLength);
  }
  throw new Error("Unknown type, must be binary type");
}
function base3(ALPHABET, name) {
  if (ALPHABET.length >= 255) {
    throw new TypeError("Alphabet too long");
  }
  var BASE_MAP = new Uint8Array(256);
  for (var j = 0; j < BASE_MAP.length; j++) {
    BASE_MAP[j] = 255;
  }
  for (var i = 0; i < ALPHABET.length; i++) {
    var x = ALPHABET.charAt(i);
    var xc = x.charCodeAt(0);
    if (BASE_MAP[xc] !== 255) {
      throw new TypeError(x + " is ambiguous");
    }
    BASE_MAP[xc] = i;
  }
  var BASE = ALPHABET.length;
  var LEADER = ALPHABET.charAt(0);
  var FACTOR = Math.log(BASE) / Math.log(256);
  var iFACTOR = Math.log(256) / Math.log(BASE);
  function encode322(source) {
    if (source instanceof Uint8Array)
      ;
    else if (ArrayBuffer.isView(source)) {
      source = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    } else if (Array.isArray(source)) {
      source = Uint8Array.from(source);
    }
    if (!(source instanceof Uint8Array)) {
      throw new TypeError("Expected Uint8Array");
    }
    if (source.length === 0) {
      return "";
    }
    var zeroes = 0;
    var length222 = 0;
    var pbegin = 0;
    var pend = source.length;
    while (pbegin !== pend && source[pbegin] === 0) {
      pbegin++;
      zeroes++;
    }
    var size = (pend - pbegin) * iFACTOR + 1 >>> 0;
    var b58 = new Uint8Array(size);
    while (pbegin !== pend) {
      var carry = source[pbegin];
      var i2 = 0;
      for (var it1 = size - 1; (carry !== 0 || i2 < length222) && it1 !== -1; it1--, i2++) {
        carry += 256 * b58[it1] >>> 0;
        b58[it1] = carry % BASE >>> 0;
        carry = carry / BASE >>> 0;
      }
      if (carry !== 0) {
        throw new Error("Non-zero carry");
      }
      length222 = i2;
      pbegin++;
    }
    var it2 = size - length222;
    while (it2 !== size && b58[it2] === 0) {
      it2++;
    }
    var str = LEADER.repeat(zeroes);
    for (; it2 < size; ++it2) {
      str += ALPHABET.charAt(b58[it2]);
    }
    return str;
  }
  function decodeUnsafe(source) {
    if (typeof source !== "string") {
      throw new TypeError("Expected String");
    }
    if (source.length === 0) {
      return new Uint8Array();
    }
    var psz = 0;
    if (source[psz] === " ") {
      return;
    }
    var zeroes = 0;
    var length222 = 0;
    while (source[psz] === LEADER) {
      zeroes++;
      psz++;
    }
    var size = (source.length - psz) * FACTOR + 1 >>> 0;
    var b256 = new Uint8Array(size);
    while (source[psz]) {
      var carry = BASE_MAP[source.charCodeAt(psz)];
      if (carry === 255) {
        return;
      }
      var i2 = 0;
      for (var it3 = size - 1; (carry !== 0 || i2 < length222) && it3 !== -1; it3--, i2++) {
        carry += BASE * b256[it3] >>> 0;
        b256[it3] = carry % 256 >>> 0;
        carry = carry / 256 >>> 0;
      }
      if (carry !== 0) {
        throw new Error("Non-zero carry");
      }
      length222 = i2;
      psz++;
    }
    if (source[psz] === " ") {
      return;
    }
    var it4 = size - length222;
    while (it4 !== size && b256[it4] === 0) {
      it4++;
    }
    var vch = new Uint8Array(zeroes + (size - it4));
    var j2 = zeroes;
    while (it4 !== size) {
      vch[j2++] = b256[it4++];
    }
    return vch;
  }
  function decode522(string) {
    var buffer = decodeUnsafe(string);
    if (buffer) {
      return buffer;
    }
    throw new Error(`Non-${name} character`);
  }
  return {
    encode: encode322,
    decodeUnsafe,
    decode: decode522
  };
}
var src3 = base3;
var _brrp__multiformats_scope_baseX3 = src3;
var base_x_default3 = _brrp__multiformats_scope_baseX3;
var Encoder3 = class {
  name;
  prefix;
  baseEncode;
  constructor(name, prefix, baseEncode) {
    this.name = name;
    this.prefix = prefix;
    this.baseEncode = baseEncode;
  }
  encode(bytes3) {
    if (bytes3 instanceof Uint8Array) {
      return `${this.prefix}${this.baseEncode(bytes3)}`;
    } else {
      throw Error("Unknown type, must be binary type");
    }
  }
};
var Decoder3 = class {
  name;
  prefix;
  baseDecode;
  prefixCodePoint;
  constructor(name, prefix, baseDecode) {
    this.name = name;
    this.prefix = prefix;
    const prefixCodePoint = prefix.codePointAt(0);
    if (prefixCodePoint === void 0) {
      throw new Error("Invalid prefix character");
    }
    this.prefixCodePoint = prefixCodePoint;
    this.baseDecode = baseDecode;
  }
  decode(text) {
    if (typeof text === "string") {
      if (text.codePointAt(0) !== this.prefixCodePoint) {
        throw Error(`Unable to decode multibase string ${JSON.stringify(text)}, ${this.name} decoder only supports inputs prefixed with ${this.prefix}`);
      }
      return this.baseDecode(text.slice(this.prefix.length));
    } else {
      throw Error("Can only multibase decode strings");
    }
  }
  or(decoder) {
    return or3(this, decoder);
  }
};
var ComposedDecoder3 = class {
  decoders;
  constructor(decoders) {
    this.decoders = decoders;
  }
  or(decoder) {
    return or3(this, decoder);
  }
  decode(input) {
    const prefix = input[0];
    const decoder = this.decoders[prefix];
    if (decoder != null) {
      return decoder.decode(input);
    } else {
      throw RangeError(`Unable to decode multibase string ${JSON.stringify(input)}, only inputs prefixed with ${Object.keys(this.decoders)} are supported`);
    }
  }
};
function or3(left, right) {
  return new ComposedDecoder3({
    ...left.decoders ?? { [left.prefix]: left },
    ...right.decoders ?? { [right.prefix]: right }
  });
}
var Codec3 = class {
  name;
  prefix;
  baseEncode;
  baseDecode;
  encoder;
  decoder;
  constructor(name, prefix, baseEncode, baseDecode) {
    this.name = name;
    this.prefix = prefix;
    this.baseEncode = baseEncode;
    this.baseDecode = baseDecode;
    this.encoder = new Encoder3(name, prefix, baseEncode);
    this.decoder = new Decoder3(name, prefix, baseDecode);
  }
  encode(input) {
    return this.encoder.encode(input);
  }
  decode(input) {
    return this.decoder.decode(input);
  }
};
function from3({ name, prefix, encode: encode322, decode: decode522 }) {
  return new Codec3(name, prefix, encode322, decode522);
}
function baseX3({ name, prefix, alphabet }) {
  const { encode: encode322, decode: decode522 } = base_x_default3(alphabet, name);
  return from3({
    prefix,
    name,
    encode: encode322,
    decode: (text) => coerce22(decode522(text))
  });
}
function decode6(string, alphabetIdx, bitsPerChar, name) {
  let end = string.length;
  while (string[end - 1] === "=") {
    --end;
  }
  const out = new Uint8Array(end * bitsPerChar / 8 | 0);
  let bits = 0;
  let buffer = 0;
  let written = 0;
  for (let i = 0; i < end; ++i) {
    const value = alphabetIdx[string[i]];
    if (value === void 0) {
      throw new SyntaxError(`Non-${name} character`);
    }
    buffer = buffer << bitsPerChar | value;
    bits += bitsPerChar;
    if (bits >= 8) {
      bits -= 8;
      out[written++] = 255 & buffer >> bits;
    }
  }
  if (bits >= bitsPerChar || (255 & buffer << 8 - bits) !== 0) {
    throw new SyntaxError("Unexpected end of data");
  }
  return out;
}
function encode4(data, alphabet, bitsPerChar) {
  const pad = alphabet[alphabet.length - 1] === "=";
  const mask = (1 << bitsPerChar) - 1;
  let out = "";
  let bits = 0;
  let buffer = 0;
  for (let i = 0; i < data.length; ++i) {
    buffer = buffer << 8 | data[i];
    bits += 8;
    while (bits > bitsPerChar) {
      bits -= bitsPerChar;
      out += alphabet[mask & buffer >> bits];
    }
  }
  if (bits !== 0) {
    out += alphabet[mask & buffer << bitsPerChar - bits];
  }
  if (pad) {
    while ((out.length * bitsPerChar & 7) !== 0) {
      out += "=";
    }
  }
  return out;
}
function createAlphabetIdx3(alphabet) {
  const alphabetIdx = {};
  for (let i = 0; i < alphabet.length; ++i) {
    alphabetIdx[alphabet[i]] = i;
  }
  return alphabetIdx;
}
function rfc46483({ name, prefix, bitsPerChar, alphabet }) {
  const alphabetIdx = createAlphabetIdx3(alphabet);
  return from3({
    prefix,
    name,
    encode(input) {
      return encode4(input, alphabet, bitsPerChar);
    },
    decode(input) {
      return decode6(input, alphabetIdx, bitsPerChar, name);
    }
  });
}
var base323 = rfc46483({
  prefix: "b",
  name: "base32",
  alphabet: "abcdefghijklmnopqrstuvwxyz234567",
  bitsPerChar: 5
});
var base32upper3 = rfc46483({
  prefix: "B",
  name: "base32upper",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567",
  bitsPerChar: 5
});
var base32pad3 = rfc46483({
  prefix: "c",
  name: "base32pad",
  alphabet: "abcdefghijklmnopqrstuvwxyz234567=",
  bitsPerChar: 5
});
var base32padupper3 = rfc46483({
  prefix: "C",
  name: "base32padupper",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567=",
  bitsPerChar: 5
});
var base32hex3 = rfc46483({
  prefix: "v",
  name: "base32hex",
  alphabet: "0123456789abcdefghijklmnopqrstuv",
  bitsPerChar: 5
});
var base32hexupper3 = rfc46483({
  prefix: "V",
  name: "base32hexupper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUV",
  bitsPerChar: 5
});
var base32hexpad3 = rfc46483({
  prefix: "t",
  name: "base32hexpad",
  alphabet: "0123456789abcdefghijklmnopqrstuv=",
  bitsPerChar: 5
});
var base32hexpadupper3 = rfc46483({
  prefix: "T",
  name: "base32hexpadupper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUV=",
  bitsPerChar: 5
});
var base32z3 = rfc46483({
  prefix: "h",
  name: "base32z",
  alphabet: "ybndrfg8ejkmcpqxot1uwisza345h769",
  bitsPerChar: 5
});
var base363 = baseX3({
  prefix: "k",
  name: "base36",
  alphabet: "0123456789abcdefghijklmnopqrstuvwxyz"
});
var base36upper3 = baseX3({
  prefix: "K",
  name: "base36upper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
});
var base58btc3 = baseX3({
  name: "base58btc",
  prefix: "z",
  alphabet: "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
});
var base58flickr3 = baseX3({
  name: "base58flickr",
  prefix: "Z",
  alphabet: "123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ"
});
var encode_13 = encode23;
var MSB3 = 128;
var REST3 = 127;
var MSBALL3 = ~REST3;
var INT3 = Math.pow(2, 31);
function encode23(num, out, offset) {
  out = out || [];
  offset = offset || 0;
  var oldOffset = offset;
  while (num >= INT3) {
    out[offset++] = num & 255 | MSB3;
    num /= 128;
  }
  while (num & MSBALL3) {
    out[offset++] = num & 255 | MSB3;
    num >>>= 7;
  }
  out[offset] = num | 0;
  encode23.bytes = offset - oldOffset + 1;
  return out;
}
var decode23 = read3;
var MSB$13 = 128;
var REST$13 = 127;
function read3(buf, offset) {
  var res = 0, offset = offset || 0, shift = 0, counter = offset, b, l = buf.length;
  do {
    if (counter >= l) {
      read3.bytes = 0;
      throw new RangeError("Could not decode varint");
    }
    b = buf[counter++];
    res += shift < 28 ? (b & REST$13) << shift : (b & REST$13) * Math.pow(2, shift);
    shift += 7;
  } while (b >= MSB$13);
  read3.bytes = counter - offset;
  return res;
}
var N13 = Math.pow(2, 7);
var N23 = Math.pow(2, 14);
var N33 = Math.pow(2, 21);
var N43 = Math.pow(2, 28);
var N53 = Math.pow(2, 35);
var N63 = Math.pow(2, 42);
var N73 = Math.pow(2, 49);
var N83 = Math.pow(2, 56);
var N93 = Math.pow(2, 63);
var length3 = function(value) {
  return value < N13 ? 1 : value < N23 ? 2 : value < N33 ? 3 : value < N43 ? 4 : value < N53 ? 5 : value < N63 ? 6 : value < N73 ? 7 : value < N83 ? 8 : value < N93 ? 9 : 10;
};
var varint3 = {
  encode: encode_13,
  decode: decode23,
  encodingLength: length3
};
var _brrp_varint3 = varint3;
var varint_default3 = _brrp_varint3;
function decode33(data, offset = 0) {
  const code22 = varint_default3.decode(data, offset);
  return [code22, varint_default3.decode.bytes];
}
function encodeTo3(int, target, offset = 0) {
  varint_default3.encode(int, target, offset);
  return target;
}
function encodingLength3(int) {
  return varint_default3.encodingLength(int);
}
function create3(code22, digest3) {
  const size = digest3.byteLength;
  const sizeOffset = encodingLength3(code22);
  const digestOffset = sizeOffset + encodingLength3(size);
  const bytes3 = new Uint8Array(digestOffset + size);
  encodeTo3(code22, bytes3, 0);
  encodeTo3(size, bytes3, sizeOffset);
  bytes3.set(digest3, digestOffset);
  return new Digest3(code22, size, digest3, bytes3);
}
function decode43(multihash) {
  const bytes3 = coerce22(multihash);
  const [code22, sizeOffset] = decode33(bytes3);
  const [size, digestOffset] = decode33(bytes3.subarray(sizeOffset));
  const digest3 = bytes3.subarray(sizeOffset + digestOffset);
  if (digest3.byteLength !== size) {
    throw new Error("Incorrect length");
  }
  return new Digest3(code22, size, digest3, bytes3);
}
function equals23(a, b) {
  if (a === b) {
    return true;
  } else {
    const data = b;
    return a.code === data.code && a.size === data.size && data.bytes instanceof Uint8Array && equals4(a.bytes, data.bytes);
  }
}
var Digest3 = class {
  code;
  size;
  digest;
  bytes;
  /**
   * Creates a multihash digest.
   */
  constructor(code22, size, digest3, bytes3) {
    this.code = code22;
    this.size = size;
    this.digest = digest3;
    this.bytes = bytes3;
  }
};
function format3(link2, base222) {
  const { bytes: bytes3, version } = link2;
  switch (version) {
    case 0:
      return toStringV03(bytes3, baseCache3(link2), base222 ?? base58btc3.encoder);
    default:
      return toStringV13(bytes3, baseCache3(link2), base222 ?? base323.encoder);
  }
}
var cache3 = /* @__PURE__ */ new WeakMap();
function baseCache3(cid2) {
  const baseCache222 = cache3.get(cid2);
  if (baseCache222 == null) {
    const baseCache32 = /* @__PURE__ */ new Map();
    cache3.set(cid2, baseCache32);
    return baseCache32;
  }
  return baseCache222;
}
var CID3 = class _CID3 {
  code;
  version;
  multihash;
  bytes;
  "/";
  /**
   * @param version - Version of the CID
   * @param code - Code of the codec content is encoded in, see https://github.com/multiformats/multicodec/blob/master/table.csv
   * @param multihash - (Multi)hash of the of the content.
   */
  constructor(version, code22, multihash, bytes3) {
    this.code = code22;
    this.version = version;
    this.multihash = multihash;
    this.bytes = bytes3;
    this["/"] = bytes3;
  }
  /**
   * Signalling `cid.asCID === cid` has been replaced with `cid['/'] === cid.bytes`
   * please either use `CID.asCID(cid)` or switch to new signalling mechanism
   *
   * @deprecated
   */
  get asCID() {
    return this;
  }
  // ArrayBufferView
  get byteOffset() {
    return this.bytes.byteOffset;
  }
  // ArrayBufferView
  get byteLength() {
    return this.bytes.byteLength;
  }
  toV0() {
    switch (this.version) {
      case 0: {
        return this;
      }
      case 1: {
        const { code: code22, multihash } = this;
        if (code22 !== DAG_PB_CODE3) {
          throw new Error("Cannot convert a non dag-pb CID to CIDv0");
        }
        if (multihash.code !== SHA_256_CODE3) {
          throw new Error("Cannot convert non sha2-256 multihash CID to CIDv0");
        }
        return _CID3.createV0(multihash);
      }
      default: {
        throw Error(`Can not convert CID version ${this.version} to version 0. This is a bug please report`);
      }
    }
  }
  toV1() {
    switch (this.version) {
      case 0: {
        const { code: code22, digest: digest3 } = this.multihash;
        const multihash = create3(code22, digest3);
        return _CID3.createV1(this.code, multihash);
      }
      case 1: {
        return this;
      }
      default: {
        throw Error(`Can not convert CID version ${this.version} to version 1. This is a bug please report`);
      }
    }
  }
  equals(other) {
    return _CID3.equals(this, other);
  }
  static equals(self, other) {
    const unknown = other;
    return unknown != null && self.code === unknown.code && self.version === unknown.version && equals23(self.multihash, unknown.multihash);
  }
  toString(base222) {
    return format3(this, base222);
  }
  toJSON() {
    return { "/": format3(this) };
  }
  link() {
    return this;
  }
  [Symbol.toStringTag] = "CID";
  // Legacy
  [/* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom")]() {
    return `CID(${this.toString()})`;
  }
  /**
   * Takes any input `value` and returns a `CID` instance if it was
   * a `CID` otherwise returns `null`. If `value` is instanceof `CID`
   * it will return value back. If `value` is not instance of this CID
   * class, but is compatible CID it will return new instance of this
   * `CID` class. Otherwise returns null.
   *
   * This allows two different incompatible versions of CID library to
   * co-exist and interop as long as binary interface is compatible.
   */
  static asCID(input) {
    if (input == null) {
      return null;
    }
    const value = input;
    if (value instanceof _CID3) {
      return value;
    } else if (value["/"] != null && value["/"] === value.bytes || value.asCID === value) {
      const { version, code: code22, multihash, bytes: bytes3 } = value;
      return new _CID3(version, code22, multihash, bytes3 ?? encodeCID3(version, code22, multihash.bytes));
    } else if (value[cidSymbol3] === true) {
      const { version, multihash, code: code22 } = value;
      const digest3 = decode43(multihash);
      return _CID3.create(version, code22, digest3);
    } else {
      return null;
    }
  }
  /**
   * @param version - Version of the CID
   * @param code - Code of the codec content is encoded in, see https://github.com/multiformats/multicodec/blob/master/table.csv
   * @param digest - (Multi)hash of the of the content.
   */
  static create(version, code22, digest3) {
    if (typeof code22 !== "number") {
      throw new Error("String codecs are no longer supported");
    }
    if (!(digest3.bytes instanceof Uint8Array)) {
      throw new Error("Invalid digest");
    }
    switch (version) {
      case 0: {
        if (code22 !== DAG_PB_CODE3) {
          throw new Error(`Version 0 CID must use dag-pb (code: ${DAG_PB_CODE3}) block encoding`);
        } else {
          return new _CID3(version, code22, digest3, digest3.bytes);
        }
      }
      case 1: {
        const bytes3 = encodeCID3(version, code22, digest3.bytes);
        return new _CID3(version, code22, digest3, bytes3);
      }
      default: {
        throw new Error("Invalid version");
      }
    }
  }
  /**
   * Simplified version of `create` for CIDv0.
   */
  static createV0(digest3) {
    return _CID3.create(0, DAG_PB_CODE3, digest3);
  }
  /**
   * Simplified version of `create` for CIDv1.
   *
   * @param code - Content encoding format code.
   * @param digest - Multihash of the content.
   */
  static createV1(code22, digest3) {
    return _CID3.create(1, code22, digest3);
  }
  /**
   * Decoded a CID from its binary representation. The byte array must contain
   * only the CID with no additional bytes.
   *
   * An error will be thrown if the bytes provided do not contain a valid
   * binary representation of a CID.
   */
  static decode(bytes3) {
    const [cid2, remainder] = _CID3.decodeFirst(bytes3);
    if (remainder.length !== 0) {
      throw new Error("Incorrect length");
    }
    return cid2;
  }
  /**
   * Decoded a CID from its binary representation at the beginning of a byte
   * array.
   *
   * Returns an array with the first element containing the CID and the second
   * element containing the remainder of the original byte array. The remainder
   * will be a zero-length byte array if the provided bytes only contained a
   * binary CID representation.
   */
  static decodeFirst(bytes3) {
    const specs = _CID3.inspectBytes(bytes3);
    const prefixSize = specs.size - specs.multihashSize;
    const multihashBytes = coerce22(bytes3.subarray(prefixSize, prefixSize + specs.multihashSize));
    if (multihashBytes.byteLength !== specs.multihashSize) {
      throw new Error("Incorrect length");
    }
    const digestBytes3 = multihashBytes.subarray(specs.multihashSize - specs.digestSize);
    const digest3 = new Digest3(specs.multihashCode, specs.digestSize, digestBytes3, multihashBytes);
    const cid2 = specs.version === 0 ? _CID3.createV0(digest3) : _CID3.createV1(specs.codec, digest3);
    return [cid2, bytes3.subarray(specs.size)];
  }
  /**
   * Inspect the initial bytes of a CID to determine its properties.
   *
   * Involves decoding up to 4 varints. Typically this will require only 4 to 6
   * bytes but for larger multicodec code values and larger multihash digest
   * lengths these varints can be quite large. It is recommended that at least
   * 10 bytes be made available in the `initialBytes` argument for a complete
   * inspection.
   */
  static inspectBytes(initialBytes) {
    let offset = 0;
    const next = () => {
      const [i, length222] = decode33(initialBytes.subarray(offset));
      offset += length222;
      return i;
    };
    let version = next();
    let codec = DAG_PB_CODE3;
    if (version === 18) {
      version = 0;
      offset = 0;
    } else {
      codec = next();
    }
    if (version !== 0 && version !== 1) {
      throw new RangeError(`Invalid CID version ${version}`);
    }
    const prefixSize = offset;
    const multihashCode = next();
    const digestSize = next();
    const size = offset + digestSize;
    const multihashSize = size - prefixSize;
    return { version, codec, multihashCode, digestSize, multihashSize, size };
  }
  /**
   * Takes cid in a string representation and creates an instance. If `base`
   * decoder is not provided will use a default from the configuration. It will
   * throw an error if encoding of the CID is not compatible with supplied (or
   * a default decoder).
   */
  static parse(source, base222) {
    const [prefix, bytes3] = parseCIDtoBytes3(source, base222);
    const cid2 = _CID3.decode(bytes3);
    if (cid2.version === 0 && source[0] !== "Q") {
      throw Error("Version 0 CID string must not include multibase prefix");
    }
    baseCache3(cid2).set(prefix, source);
    return cid2;
  }
};
function parseCIDtoBytes3(source, base222) {
  switch (source[0]) {
    // CIDv0 is parsed differently
    case "Q": {
      const decoder = base222 ?? base58btc3;
      return [
        base58btc3.prefix,
        decoder.decode(`${base58btc3.prefix}${source}`)
      ];
    }
    case base58btc3.prefix: {
      const decoder = base222 ?? base58btc3;
      return [base58btc3.prefix, decoder.decode(source)];
    }
    case base323.prefix: {
      const decoder = base222 ?? base323;
      return [base323.prefix, decoder.decode(source)];
    }
    case base363.prefix: {
      const decoder = base222 ?? base363;
      return [base363.prefix, decoder.decode(source)];
    }
    default: {
      if (base222 == null) {
        throw Error("To parse non base32, base36 or base58btc encoded CID multibase decoder must be provided");
      }
      return [source[0], base222.decode(source)];
    }
  }
}
function toStringV03(bytes3, cache222, base222) {
  const { prefix } = base222;
  if (prefix !== base58btc3.prefix) {
    throw Error(`Cannot string encode V0 in ${base222.name} encoding`);
  }
  const cid2 = cache222.get(prefix);
  if (cid2 == null) {
    const cid22 = base222.encode(bytes3).slice(1);
    cache222.set(prefix, cid22);
    return cid22;
  } else {
    return cid2;
  }
}
function toStringV13(bytes3, cache222, base222) {
  const { prefix } = base222;
  const cid2 = cache222.get(prefix);
  if (cid2 == null) {
    const cid22 = base222.encode(bytes3);
    cache222.set(prefix, cid22);
    return cid22;
  } else {
    return cid2;
  }
}
var DAG_PB_CODE3 = 112;
var SHA_256_CODE3 = 18;
function encodeCID3(version, code22, multihash) {
  const codeOffset = encodingLength3(version);
  const hashOffset = codeOffset + encodingLength3(code22);
  const bytes3 = new Uint8Array(hashOffset + multihash.byteLength);
  encodeTo3(version, bytes3, 0);
  encodeTo3(code22, bytes3, codeOffset);
  bytes3.set(multihash, hashOffset);
  return bytes3;
}
var cidSymbol3 = /* @__PURE__ */ Symbol.for("@ipld/js-cid/CID");
var code3 = 85;
var SHA256_CODE3 = 18;
async function computeCid(bytes3) {
  const digest3 = create3(SHA256_CODE3, sha256(new Uint8Array(bytes3)));
  return CID3.create(1, code3, digest3).toString();
}
function isCanonicalRawCid3(cidString) {
  let cid2;
  try {
    cid2 = CID3.parse(cidString);
  } catch {
    return false;
  }
  return cid2.version === 1 && cid2.code === code3 && cid2.multihash.code === SHA256_CODE3 && // `toString` of a parsed CID gives back the string it was parsed from; a fresh CID is encoded again.
  CID3.createV1(cid2.code, cid2.multihash).toString() === cidString;
}
var base643 = rfc46483({
  prefix: "m",
  name: "base64",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
  bitsPerChar: 6
});
var base64pad3 = rfc46483({
  prefix: "M",
  name: "base64pad",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",
  bitsPerChar: 6
});
var base64url3 = rfc46483({
  prefix: "u",
  name: "base64url",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_",
  bitsPerChar: 6
});
var base64urlpad3 = rfc46483({
  prefix: "U",
  name: "base64urlpad",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_=",
  bitsPerChar: 6
});
function toBase64Url(bytes3) {
  return base64url3.baseEncode(bytes3);
}
function fromBase64Url3(text) {
  const bytes3 = base64url3.baseDecode(text);
  if (base64url3.baseEncode(bytes3) !== text) {
    throw new TypeError("non-canonical base64url input");
  }
  return bytes3;
}
function utf8Bytes3(text) {
  return new TextEncoder().encode(text);
}
var ED25519_MULTICODEC_PREFIX3 = Uint8Array.of(237, 1);
var PUBLIC_KEY_LENGTH = 32;
function ed25519PublicKeyFromDidKey(did) {
  if (!did.startsWith("did:key:")) {
    throw new TypeError(`not a did:key: ${did}`);
  }
  const multibase = did.slice("did:key:".length);
  const prefixed = base58btc3.decode(multibase);
  if (prefixed.length !== ED25519_MULTICODEC_PREFIX3.length + PUBLIC_KEY_LENGTH || prefixed[0] !== ED25519_MULTICODEC_PREFIX3[0] || prefixed[1] !== ED25519_MULTICODEC_PREFIX3[1]) {
    throw new TypeError("did:key does not encode an ed25519 public key");
  }
  return prefixed.slice(ED25519_MULTICODEC_PREFIX3.length);
}
function decodeBase64UrlOrNull3(value) {
  try {
    return fromBase64Url3(value);
  } catch {
    return null;
  }
}
var base64UrlString3 = () => external_exports3.string().refine((value) => decodeBase64UrlOrNull3(value) !== null, {
  message: "expected strictly-decodable unpadded base64url"
});
function isCanonicalHttpsOrigin3(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.origin === value;
}
var sessionJwkCommonFields3 = {
  alg: external_exports3.string().min(1).optional(),
  use: external_exports3.string().min(1).optional(),
  key_ops: external_exports3.array(external_exports3.string().min(1)).optional(),
  kid: external_exports3.string().min(1).optional(),
  ext: external_exports3.boolean().optional()
};
var okpPrivateJwkSchema3 = external_exports3.object({
  kty: external_exports3.literal("OKP"),
  crv: external_exports3.string().min(1),
  x: base64UrlString3(),
  d: base64UrlString3(),
  ...sessionJwkCommonFields3
}).strict();
var ecPrivateJwkSchema3 = external_exports3.object({
  kty: external_exports3.literal("EC"),
  crv: external_exports3.string().min(1),
  x: base64UrlString3(),
  y: base64UrlString3(),
  d: base64UrlString3(),
  ...sessionJwkCommonFields3
}).strict();
var sessionJwkSchema3 = external_exports3.discriminatedUnion("kty", [
  okpPrivateJwkSchema3,
  ecPrivateJwkSchema3
]);
var policyTargetSchema3 = external_exports3.object({
  kind: external_exports3.literal("policy"),
  policyCid: external_exports3.string().min(1),
  /** Canonical policy bytes, base64url-encoded (bytes are not JSON). */
  policyBytes: base64UrlString3()
}).strict();
var bearerKeyTargetSchema3 = external_exports3.object({
  kind: external_exports3.literal("bearerKey"),
  sessionJwk: sessionJwkSchema3
}).strict();
var recipientDidTargetSchema3 = external_exports3.object({
  kind: external_exports3.literal("recipientDid"),
  did: external_exports3.string().regex(/^did:[a-z0-9]+:.+$/, "expected a DID")
}).strict();
var authorizationTargetSchema3 = external_exports3.discriminatedUnion("kind", [
  policyTargetSchema3,
  bearerKeyTargetSchema3,
  recipientDidTargetSchema3
]);
function isCanonicalResourcePath3(value) {
  if (value.length === 0) return false;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return false;
  if (/%2f|%5c|%2e/i.test(value)) return false;
  return value.split("/").every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}
function isCanonicalPathSegment3(value) {
  return isCanonicalResourcePath3(value) && !value.includes("/");
}
var resourceSelectorSchema3 = external_exports3.object({
  kind: external_exports3.union([external_exports3.literal("exact"), external_exports3.literal("prefix")]),
  path: external_exports3.string().min(1)
}).strict().superRefine((selector, ctx) => {
  const body = selector.kind === "prefix" && selector.path.endsWith("/") ? selector.path.slice(0, -1) : selector.path;
  if (!isCanonicalResourcePath3(body)) {
    ctx.addIssue({
      code: external_exports3.ZodIssueCode.custom,
      path: ["path"],
      message: "expected a canonical resource path (non-empty segments, no . or .. segments, no //, no backslash, no %2f/%5c/%2e, no control chars)"
    });
  }
});
var targetSchema3 = external_exports3.object({
  origin: external_exports3.string().refine(isCanonicalHttpsOrigin3, {
    message: "expected a canonical https origin (https://host[:port], nothing else)"
  }),
  nodeAudience: external_exports3.string().min(1),
  spaceId: external_exports3.string().refine(isCanonicalPathSegment3, {
    message: "expected a single canonical path segment (spaceId joins the resource URI; separators/traversal would alias grants)"
  }),
  resource: resourceSelectorSchema3
}).strict();
var displaySchema3 = external_exports3.object({
  senderName: external_exports3.string().optional(),
  filename: external_exports3.string().optional(),
  recipientHint: external_exports3.string().optional(),
  /**
   * Presentation preference only (viewer spec §1): may narrow, never widen;
   * capabilities always win.
   */
  mode: external_exports3.union([external_exports3.literal("document"), external_exports3.literal("source"), external_exports3.literal("folder")]).optional()
}).strict();
var contentPointerSchema3 = external_exports3.object({
  cid: external_exports3.string().refine(isCanonicalRawCid3, {
    message: "expected a canonical CIDv1 raw sha2-256 base32 CID"
  }),
  key: external_exports3.string().refine((value) => decodeBase64UrlOrNull3(value)?.length === 32, {
    message: "expected base64url decoding to exactly 32 bytes"
  })
}).strict();
var signatureSchema3 = external_exports3.object({
  /** did:key of the sender's ed25519 signing key. */
  signerDid: external_exports3.string().regex(/^did:key:z[1-9A-HJ-NP-Za-km-z]+$/, "expected a did:key"),
  algorithm: external_exports3.literal("Ed25519"),
  /** base64url-encoded ed25519 signature over the JCS bytes of all other fields. */
  value: external_exports3.string().refine((value) => decodeBase64UrlOrNull3(value)?.length === 64, {
    message: "expected base64url decoding to exactly 64 bytes"
  })
}).strict();
var unsignedShareEnvelopeSchema3 = external_exports3.object({
  version: external_exports3.literal(1),
  shareId: external_exports3.string().min(1),
  /** Full signed delegation chain, opaque serialized form. */
  delegation: external_exports3.string().min(1),
  authorizationTarget: authorizationTargetSchema3,
  target: targetSchema3,
  display: displaySchema3,
  /** ISO 8601 UTC datetime. Advisory here; enforcement is the delegation's. */
  expiry: external_exports3.string().datetime(),
  /** Bearer-slice sealed-content pointer (see contentPointerSchema). */
  content: contentPointerSchema3.optional()
}).strict();
var shareEnvelopeSchema3 = unsignedShareEnvelopeSchema3.extend({ signature: signatureSchema3 }).strict();
var recipientMatcherSchema3 = external_exports3.discriminatedUnion("kind", [
  external_exports3.object({ kind: external_exports3.literal("exactEmail"), value: external_exports3.string().min(3).regex(/^[^@\s]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/) }).strict(),
  external_exports3.object({ kind: external_exports3.literal("emailDomain"), value: external_exports3.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/) }).strict(),
  external_exports3.object({ kind: external_exports3.literal("recipientDid"), value: external_exports3.string().regex(/^did:[a-z0-9]+:.+$/) }).strict(),
  external_exports3.object({ kind: external_exports3.literal("policyDigest"), value: external_exports3.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict(),
  external_exports3.object({ kind: external_exports3.literal("bearer") }).strict()
]);
var shareActionSchema3 = external_exports3.union([external_exports3.literal("read"), external_exports3.literal("list"), external_exports3.literal("edit")]);
var kvContentSourceSchema3 = external_exports3.object({
  kind: external_exports3.literal("kv"),
  space: external_exports3.string().min(1),
  path: external_exports3.string().min(1),
  action: external_exports3.literal("tinycloud.kv/get")
}).strict();
var sqlContentSourceSchema3 = external_exports3.object({
  kind: external_exports3.literal("sql"),
  space: external_exports3.string().min(1),
  database: external_exports3.string().min(1),
  path: external_exports3.string().min(1),
  statement: external_exports3.string().min(1),
  arguments: external_exports3.record(external_exports3.string(), external_exports3.number().int()),
  argumentsDigest: external_exports3.string().regex(/^[A-Za-z0-9_-]{43}$/),
  action: external_exports3.literal("tinycloud.sql/read")
}).strict();
var contentSourceSchema3 = external_exports3.discriminatedUnion("kind", [kvContentSourceSchema3, sqlContentSourceSchema3]);
var v2TargetSchema3 = external_exports3.object({
  origin: external_exports3.string().refine(isCanonicalHttpsOrigin3, { message: "expected a canonical https origin" }),
  nodeAudience: external_exports3.string().min(1),
  spaceId: external_exports3.string().refine(isCanonicalPathSegment3, { message: "expected a canonical space id" })
}).strict();
var shareDecryptionSchema3 = external_exports3.object({
  networkId: external_exports3.string().min(1),
  action: external_exports3.literal("tinycloud.encryption/decrypt")
}).strict();
var ownerAuthoritySchema3 = external_exports3.object({
  registrationCid: external_exports3.string().min(1),
  shareCid: external_exports3.string().min(1),
  envelopeCid: external_exports3.string().min(1),
  enforcementDelegation: external_exports3.record(external_exports3.string(), external_exports3.unknown()),
  outerEnvelope: external_exports3.record(external_exports3.string(), external_exports3.unknown()),
  /** Node-signed registration evidence; required by trusted policy adapters. */
  registrationReceipt: external_exports3.object({
    registration: external_exports3.record(external_exports3.string(), external_exports3.unknown()),
    proof: external_exports3.record(external_exports3.string(), external_exports3.unknown())
  }).strict().optional()
}).strict();
var contentMetadataSchema3 = external_exports3.object({
  mediaType: external_exports3.string().min(1).max(128).optional(),
  byteLength: external_exports3.number().int().nonnegative().max(100 * 1024 * 1024).optional(),
  filename: external_exports3.string().min(1).max(255).optional(),
  encoding: external_exports3.literal("utf-8").optional(),
  /** Encrypted presentation discriminator. The fixed entry point is index.html. */
  artifact: external_exports3.literal("html").optional()
}).strict();
var deliveryEmailSchema3 = external_exports3.string().email();
function isEnvelopeDeliveryEmail2(value) {
  return deliveryEmailSchema3.safeParse(value).success;
}
var unsignedShareEnvelopeV2BaseSchema3 = external_exports3.object({
  version: external_exports3.literal(2),
  shareId: external_exports3.string().min(1),
  recipientMatcher: recipientMatcherSchema3,
  deliveryEmail: deliveryEmailSchema3.optional(),
  actions: external_exports3.array(shareActionSchema3).min(1).max(3),
  resource: resourceSelectorSchema3,
  target: v2TargetSchema3,
  delegationCid: external_exports3.string().min(1),
  authorityMaterialHandle: external_exports3.string().min(1),
  authorityMaterialDigest: external_exports3.string().regex(/^[A-Za-z0-9_-]{43}$/),
  decryption: shareDecryptionSchema3.optional(),
  contentSource: contentSourceSchema3,
  contentSourceDigest: external_exports3.string().regex(/^[A-Za-z0-9_-]{43}$/),
  authorizationTarget: authorizationTargetSchema3,
  display: displaySchema3,
  expiry: external_exports3.string().datetime(),
  encrypted: external_exports3.boolean(),
  content: contentPointerSchema3.optional(),
  metadata: contentMetadataSchema3,
  ownerAuthority: ownerAuthoritySchema3.optional()
}).strict();
function validateV2Invariants3(value, ctx) {
  const actions = [...value.actions];
  if (new Set(actions).size !== actions.length) ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["actions"], message: "actions must be unique" });
  if (actions.some((action, index) => action !== ["read", "list", "edit"].filter((candidate) => actions.includes(candidate))[index])) ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["actions"], message: "actions must be canonically ordered" });
  if (!value.encrypted && value.recipientMatcher.kind !== "policyDigest") ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["recipientMatcher"], message: "safe plaintext must carry only a matcher digest" });
  if (!value.encrypted && value.authorizationTarget.kind !== "policy") ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["encrypted"], message: "unencrypted content requires a policy target" });
  if (!value.encrypted && value.content !== void 0) ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["content"], message: "policy-only plaintext cannot carry content" });
  if (value.encrypted && (value.metadata.mediaType === void 0 || value.metadata.filename === void 0 || value.metadata.byteLength === void 0)) ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["metadata"], message: "encrypted shares must describe their content" });
  if (!value.encrypted && Object.keys(value.metadata).length !== 0) ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["metadata"], message: "policy-only plaintext cannot describe content" });
  if (!value.encrypted && value.metadata.encoding !== void 0) ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["metadata", "encoding"], message: "policy-only plaintext cannot carry content encoding" });
  if (value.metadata.artifact === "html" && (!value.encrypted || value.resource.kind !== "prefix" || !value.actions.includes("read") || !value.actions.includes("list"))) ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["metadata", "artifact"], message: "html artifacts require an encrypted readable prefix" });
  if (!value.encrypted && (value.display.senderName !== void 0 || value.display.filename !== void 0 || value.display.recipientHint !== void 0)) ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["display"], message: "policy-only plaintext cannot carry display metadata" });
  if (!value.encrypted && value.deliveryEmail !== void 0) ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["deliveryEmail"], message: "policy-only plaintext cannot carry delivery metadata" });
  if (value.recipientMatcher.kind === "exactEmail" && value.deliveryEmail !== void 0 && value.deliveryEmail !== value.recipientMatcher.value) ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["deliveryEmail"], message: "delivery email must match the exact matcher" });
  if (value.recipientMatcher.kind === "emailDomain" && value.deliveryEmail !== void 0 && value.deliveryEmail.toLowerCase().endsWith(`@${value.recipientMatcher.value}`) === false) ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["deliveryEmail"], message: "delivery email must belong to the matcher domain" });
  if (value.contentSource.kind === "kv" && value.contentSource.action !== "tinycloud.kv/get") ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["contentSource"], message: "source action mismatch" });
  if (value.contentSource.kind === "sql" && value.contentSource.action !== "tinycloud.sql/read") ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["contentSource"], message: "source action mismatch" });
}
var unsignedShareEnvelopeV2Schema3 = unsignedShareEnvelopeV2BaseSchema3.superRefine(validateV2Invariants3);
var shareEnvelopeV2Schema3 = unsignedShareEnvelopeV2BaseSchema3.extend({ signature: signatureSchema3 }).strict().superRefine(validateV2Invariants3);
var unifiedResourceSchema3 = external_exports3.string().refine((value) => {
  const marker = value.indexOf("/kv/");
  if (marker < 1) return false;
  const space = value.slice(0, marker);
  const legacy = space.startsWith("tinycloud://");
  if (legacy ? /[:/?#%]/.test(space.slice("tinycloud://".length)) : !space.startsWith("tinycloud:") || /[/?#%]/.test(space)) return false;
  const path = value.slice(marker + 4);
  return !path.startsWith("/") && !path.endsWith("/") && !path.includes("//") && path.split("/").every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}, { message: "expected canonical TinyCloud KV resource" });
var unifiedEncryptionNetworkSchema3 = external_exports3.string().refine((value) => {
  if (!value.startsWith("urn:tinycloud:encryption:")) return false;
  const rest = value.slice("urn:tinycloud:encryption:".length);
  const separator = rest.lastIndexOf(":");
  const owner = separator < 0 ? "" : rest.slice(0, separator);
  const network = separator < 0 ? "" : rest.slice(separator + 1);
  return owner.startsWith("did:") && owner.length > 4 && network.length > 0 && !/[:/%?#\s]/.test(network);
}, { message: "expected canonical TinyCloud encryption network" });
var unifiedEncryptionResourceSchema3 = external_exports3.string().refine((value) => {
  const prefix = "urn:tinycloud:encryption:";
  if (!value.startsWith(prefix)) return false;
  const match = /^(did:.+):([^/:?#\s]+)(?:\/(.+))?$/.exec(value.slice(prefix.length));
  if (match === null) return false;
  const path = match[3];
  return path === void 0 || path.split("/").every(
    (segment) => segment.length > 0 && segment !== "." && segment !== ".." && !/[\\:%?#\s]/.test(segment)
  );
}, { message: "expected a canonical TinyCloud encryption resource" });
var unifiedEncryptionKeyPathSchema3 = external_exports3.string().regex(/^share\/[^/]+$/).refine(
  (value) => {
    const segment = value.slice("share/".length);
    return segment !== "." && segment !== ".." && !/[\\:%?#\s]/.test(segment);
  },
  { message: "expected an exact share key path" }
);
var unifiedKvCapabilitySchema3 = external_exports3.object({
  kind: external_exports3.literal("kv"),
  resource: unifiedResourceSchema3,
  selector: external_exports3.union([external_exports3.literal("exact"), external_exports3.literal("prefix")]),
  actions: external_exports3.array(external_exports3.union([
    external_exports3.literal("tinycloud.kv/get"),
    external_exports3.literal("tinycloud.kv/list"),
    external_exports3.literal("tinycloud.kv/metadata"),
    external_exports3.literal("tinycloud.kv/put")
  ])).min(1)
}).strict();
var unifiedEncryptionCapabilitySchema3 = external_exports3.object({
  kind: external_exports3.literal("encryption"),
  resource: unifiedEncryptionResourceSchema3,
  action: external_exports3.literal("tinycloud.encryption/decrypt")
}).strict();
var unifiedCapabilitySchema3 = external_exports3.union([unifiedKvCapabilitySchema3, unifiedEncryptionCapabilitySchema3]);
var unifiedContentSourceSchema3 = external_exports3.object({
  shareId: external_exports3.string().min(1),
  kvResource: unifiedResourceSchema3,
  selector: external_exports3.union([external_exports3.literal("exact"), external_exports3.literal("prefix")]),
  encryptionNetwork: unifiedEncryptionNetworkSchema3,
  encryptionKeyPath: unifiedEncryptionKeyPathSchema3.optional(),
  encryptedSymmetricKeyDigestHex: external_exports3.string().regex(/^[0-9a-f]{64}$/),
  keyVersion: external_exports3.number().int().positive(),
  mode: external_exports3.union([external_exports3.literal("mutable"), external_exports3.literal("immutable")]),
  initialCiphertextDigestHex: external_exports3.string().regex(/^[0-9a-f]{64}$/).optional()
}).strict();
var unifiedPolicyV1Schema3 = external_exports3.object({
  schema: external_exports3.literal("xyz.tinycloud.policy/policy/v1"),
  policyId: external_exports3.string().regex(/^pol_[a-z2-7]+$/),
  ownerDid: external_exports3.string().min(1),
  createdAt: external_exports3.string().datetime({ offset: true }),
  expiresAt: external_exports3.string().datetime({ offset: true }).optional(),
  contentSource: unifiedContentSourceSchema3,
  capabilityCeiling: external_exports3.array(unifiedCapabilitySchema3).min(2),
  signature: external_exports3.object({ suite: external_exports3.string().min(1), signerDid: external_exports3.string().min(1), value: external_exports3.string().min(1) }).strict()
}).strict();
var policyCredentialRequirementV1Schema3 = external_exports3.object({
  type: external_exports3.literal("TinyCloudPolicyCredentialRequirement"),
  version: external_exports3.literal(1),
  requirementDigest: external_exports3.string().regex(/^[A-Za-z0-9_-]{43}$/),
  descriptorDigest: external_exports3.string().regex(/^[A-Za-z0-9_-]{43}$/),
  issuerDid: external_exports3.string().min(1),
  issuerKid: external_exports3.string().min(1),
  profile: external_exports3.object({ id: external_exports3.string().min(1), version: external_exports3.literal(1) }).strict(),
  credentialType: external_exports3.object({ id: external_exports3.string().min(1), version: external_exports3.literal(1) }).strict()
}).strict();
var unifiedPolicyV2Schema3 = external_exports3.object({
  schema: external_exports3.literal("xyz.tinycloud.policy/policy/v2"),
  policyId: external_exports3.string().regex(/^pol_[a-z2-7]+$/),
  ownerDid: external_exports3.string().min(1),
  createdAt: external_exports3.string().datetime({ offset: true }),
  expiresAt: external_exports3.string().datetime({ offset: true }).optional(),
  contentSource: unifiedContentSourceSchema3,
  capabilityCeiling: external_exports3.array(unifiedCapabilitySchema3).min(2),
  credentialRequirement: policyCredentialRequirementV1Schema3,
  signature: external_exports3.object({ suite: external_exports3.literal("Ed25519"), signerDid: external_exports3.string().min(1), value: external_exports3.string().min(1) }).strict()
}).strict();
var unifiedPolicySchema3 = external_exports3.discriminatedUnion("schema", [
  unifiedPolicyV1Schema3,
  unifiedPolicyV2Schema3
]);
var unifiedRootSchema3 = external_exports3.object({
  cid: external_exports3.string().min(1),
  authorization: external_exports3.string().regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/),
  role: external_exports3.union([external_exports3.literal("policy-authority"), external_exports3.literal("policy-enforcement")])
}).strict();
var attestedEnforcerBindingV2Schema3 = external_exports3.object({
  schema: external_exports3.literal("xyz.tinycloud.policy/attested-enforcer/v2"),
  enforcerDid: external_exports3.string().regex(/^did:key:z[1-9A-HJ-NP-Za-km-z]+$/),
  nodeAudience: external_exports3.string().min(1),
  attestationBindingDigestHex: external_exports3.string().regex(/^[0-9a-f]{64}$/),
  issuedAt: external_exports3.string().datetime({ offset: true }),
  expiresAt: external_exports3.string().datetime({ offset: true }),
  signature: external_exports3.object({ suite: external_exports3.literal("Ed25519"), signerDid: external_exports3.string().min(1), value: base64UrlString3() }).strict()
}).strict();
var v3TargetSchema3 = external_exports3.object({
  origin: external_exports3.string().refine(isCanonicalHttpsOrigin3, { message: "expected a canonical https origin" }),
  nodeAudience: external_exports3.string().min(1),
  spaceId: external_exports3.string().refine(isCanonicalPathSegment3, { message: "expected a canonical space id" })
}).strict();
var ARTIFACT_ID_PATTERN3 = /^[a-z0-9][a-z0-9_-]{2,62}$/;
var artifactPinSchema3 = external_exports3.object({
  v: external_exports3.literal(1),
  artifactId: external_exports3.string().regex(ARTIFACT_ID_PATTERN3),
  version: external_exports3.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  /** SHA-256 (lowercase hex) of the exact `manifest.json` bytes. The manifest itself stays an owner-side record. */
  manifestSha256: external_exports3.string().regex(/^[0-9a-f]{64}$/),
  /** An addressed share reads one exact file, so exactly one entry: the stored bytes (ciphertext) it will fetch. */
  files: external_exports3.array(external_exports3.object({
    path: external_exports3.string().min(1).max(255),
    sha256: external_exports3.string().regex(/^[0-9a-f]{64}$/),
    bytes: external_exports3.number().int().nonnegative()
  }).strict()).length(1)
}).strict();
var unsignedShareEnvelopeV3BaseSchema3 = external_exports3.object({
  version: external_exports3.literal(3),
  shareId: external_exports3.string().min(1),
  recipientMatcher: recipientMatcherSchema3,
  deliveryEmail: deliveryEmailSchema3.optional(),
  actions: external_exports3.array(shareActionSchema3).min(1).max(3),
  resource: resourceSelectorSchema3,
  target: v3TargetSchema3,
  policy: unifiedPolicySchema3,
  policyCid: external_exports3.string().min(1),
  policyRoot: unifiedRootSchema3,
  enforcementRoot: unifiedRootSchema3,
  attestedEnforcerBinding: attestedEnforcerBindingV2Schema3,
  contentSource: unifiedContentSourceSchema3,
  contentSourceDigestHex: external_exports3.string().regex(/^[0-9a-f]{64}$/),
  encryptionNetwork: unifiedEncryptionNetworkSchema3,
  expiry: external_exports3.string().datetime({ offset: true }),
  display: displaySchema3,
  encrypted: external_exports3.literal(true),
  metadata: contentMetadataSchema3,
  /**
   * TC-1428: an owner-signed statement that this share reads one write-once artifact version. Additive: absent on
   * every other share, and covered by the envelope signature because the signature spans the whole unsigned object.
   * The shape is checked here; its binding to the content source is `verifyArtifactShare` in share-sdk.
   */
  artifactPin: artifactPinSchema3.optional()
}).strict();
function validateV3Invariants3(value, ctx) {
  const actions = [...value.actions];
  if (new Set(actions).size !== actions.length || actions.some((action, index) => action !== ["read", "list", "edit"].filter((candidate) => actions.includes(candidate))[index])) {
    ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["actions"], message: "actions must be unique and canonically ordered" });
  }
  if (value.policyRoot.role !== "policy-authority" || value.enforcementRoot.role !== "policy-enforcement") {
    ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["policyRoot", "role"], message: "root roles are fixed" });
  }
  if (value.policyCid.length === 0 || value.policyCid === value.policyRoot.cid || value.policyCid === value.enforcementRoot.cid) {
    ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["policyCid"], message: "policy CID must be distinct from both roots" });
  }
  if (value.contentSource.encryptionNetwork !== value.encryptionNetwork) {
    ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["encryptionNetwork"], message: "encryption network is not bound to the source" });
  }
  if (value.attestedEnforcerBinding.nodeAudience !== value.target.nodeAudience || value.attestedEnforcerBinding.signature.signerDid !== value.attestedEnforcerBinding.nodeAudience || Date.parse(value.attestedEnforcerBinding.expiresAt) < Date.parse(value.expiry)) {
    ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["attestedEnforcerBinding"], message: "enforcer binding does not cover the target and share lifetime" });
  }
  const encryptionKeyPath = value.contentSource.encryptionKeyPath;
  if (encryptionKeyPath !== void 0 && encryptionKeyPath !== `share/${value.contentSource.shareId}`) {
    ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["contentSource", "encryptionKeyPath"], message: "share key path must name this share" });
  }
  if (value.policy.contentSource.shareId !== value.contentSource.shareId || value.policy.contentSource.kvResource !== value.contentSource.kvResource || value.policy.contentSource.selector !== value.contentSource.selector || value.policy.contentSource.encryptionNetwork !== value.encryptionNetwork || value.policy.contentSource.encryptionKeyPath !== encryptionKeyPath || value.policy.contentSource.encryptedSymmetricKeyDigestHex !== value.contentSource.encryptedSymmetricKeyDigestHex || value.policy.contentSource.keyVersion !== value.contentSource.keyVersion || value.policy.contentSource.mode !== value.contentSource.mode || value.policy.contentSource.initialCiphertextDigestHex !== value.contentSource.initialCiphertextDigestHex) {
    ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["contentSource"], message: "content source is not bound to policy" });
  }
  if (value.policy.signature.suite !== "Ed25519" || value.policy.signature.signerDid !== value.policy.ownerDid) {
    ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["policy", "signature"], message: "policy must be signed by its owner" });
  }
  const kvCapabilities = value.policy.capabilityCeiling.filter((capability) => capability.kind === "kv");
  const expectedEncryptionResource = encryptionKeyPath === void 0 ? value.encryptionNetwork : `${value.encryptionNetwork}/${encryptionKeyPath}`;
  const decryptCapabilities = value.policy.capabilityCeiling.filter((capability) => capability.kind === "encryption" && capability.resource === expectedEncryptionResource && capability.action === "tinycloud.encryption/decrypt");
  if (value.policy.capabilityCeiling.length !== 2 || kvCapabilities.length !== 1 || decryptCapabilities.length !== 1 || kvCapabilities[0]?.resource !== value.contentSource.kvResource || kvCapabilities[0]?.selector !== value.contentSource.selector) {
    ctx.addIssue({ code: external_exports3.ZodIssueCode.custom, path: ["policy", "capabilityCeiling"], message: "policy ceiling must contain the exact decrypt resource" });
  }
}
var unsignedShareEnvelopeV3Schema3 = unsignedShareEnvelopeV3BaseSchema3.superRefine(validateV3Invariants3);
var shareEnvelopeV3Schema3 = unsignedShareEnvelopeV3BaseSchema3.extend({ signature: signatureSchema3 }).strict().superRefine(validateV3Invariants3);
var ENVELOPE_AAD_LABEL3 = "tinycloud-share-envelope-v1";
var SEALED_BLOB_VERSION = 1;
var AAD3 = utf8Bytes3(ENVELOPE_AAD_LABEL3);
var KEY_LENGTH = 32;
var NONCE_LENGTH = 12;
var TAG_LENGTH = 16;
var HEADER_LENGTH = 1;
function assertKey(key32) {
  if (key32.length !== KEY_LENGTH) {
    throw new TypeError(`key must be ${KEY_LENGTH} bytes, got ${key32.length}`);
  }
}
async function importAesKey(key32, usage) {
  assertKey(key32);
  return globalThis.crypto.subtle.importKey(
    "raw",
    key32,
    "AES-GCM",
    false,
    [usage]
  );
}
function generateKey() {
  return globalThis.crypto.getRandomValues(new Uint8Array(KEY_LENGTH));
}
async function seal(plaintextBytes, key32) {
  const { nonce, ciphertext } = await encryptEnvelope(plaintextBytes, key32);
  const blob = new Uint8Array(HEADER_LENGTH + nonce.length + ciphertext.length);
  blob[0] = SEALED_BLOB_VERSION;
  blob.set(nonce, HEADER_LENGTH);
  blob.set(ciphertext, HEADER_LENGTH + nonce.length);
  return { blob, cid: await computeCid(blob) };
}
async function open(blob, key32) {
  if (blob.length < HEADER_LENGTH + NONCE_LENGTH + TAG_LENGTH) {
    throw new TypeError(`sealed blob too short: ${blob.length} bytes`);
  }
  if (blob[0] !== SEALED_BLOB_VERSION) {
    throw new TypeError(`unknown sealed blob version: ${blob[0]}`);
  }
  const nonce = blob.subarray(HEADER_LENGTH, HEADER_LENGTH + NONCE_LENGTH);
  const ciphertext = blob.subarray(HEADER_LENGTH + NONCE_LENGTH);
  return decryptEnvelope(nonce, ciphertext, key32);
}
async function encryptEnvelope(plaintextBytes, key32) {
  const key = await importAesKey(key32, "encrypt");
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(NONCE_LENGTH));
  const ciphertext = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, additionalData: AAD3 },
      key,
      plaintextBytes
    )
  );
  return { nonce, ciphertext };
}
async function decryptEnvelope(nonce, ciphertext, key32) {
  if (nonce.length !== NONCE_LENGTH) {
    throw new TypeError(`nonce must be ${NONCE_LENGTH} bytes, got ${nonce.length}`);
  }
  const key = await importAesKey(key32, "decrypt");
  return new Uint8Array(
    await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: nonce, additionalData: AAD3 },
      key,
      ciphertext
    )
  );
}
function isPlainRecord2(value) {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function assertNoLoneSurrogates2(text) {
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit >= 56320 && unit <= 57343) {
      throw new TypeError(
        `cannot canonicalize string with unpaired low surrogate at index ${i}`
      );
    }
    if (unit >= 55296 && unit <= 56319) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 56320 && next <= 57343)) {
        throw new TypeError(
          `cannot canonicalize string with unpaired high surrogate at index ${i}`
        );
      }
      i++;
    }
  }
}
function serializeString2(text) {
  assertNoLoneSurrogates2(text);
  return JSON.stringify(text);
}
function serialize2(value) {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return JSON.stringify(value);
    case "string":
      return serializeString2(value);
    case "number":
      if (!Number.isFinite(value)) {
        throw new TypeError(`cannot canonicalize non-finite number: ${value}`);
      }
      return JSON.stringify(value);
    case "object":
      break;
    default:
      throw new TypeError(`cannot canonicalize value of type ${typeof value}`);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => serialize2(item)).join(",")}]`;
  }
  if (!isPlainRecord2(value)) {
    throw new TypeError("cannot canonicalize non-plain object");
  }
  const keys = Object.keys(value).sort();
  const members = [];
  for (const key of keys) {
    const member = value[key];
    if (member === void 0) continue;
    members.push(`${serializeString2(key)}:${serialize2(member)}`);
  }
  return `{${members.join(",")}}`;
}
function canonicalize2(value) {
  return serialize2(value);
}
var LABEL2 = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
function isCanonicalEmailDomain2(value) {
  if (value.length === 0 || value.length > 253) return false;
  const labels = value.split(".");
  return labels.length >= 2 && labels.every((label) => LABEL2.test(label)) && !/^[0-9]+$/.test(labels.at(-1));
}
function canonicalMailbox2(value) {
  const email = value.trim().toLowerCase();
  const at = email.indexOf("@");
  if (at <= 0 || at !== email.lastIndexOf("@")) return void 0;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64 || !/^[a-z0-9#$&'*+/=?^_`{|}~-]+(?:\.[a-z0-9#$&'*+/=?^_`{|}~-]+)*$/.test(local) || !isCanonicalEmailDomain2(domain)) return void 0;
  return Object.freeze({ email, domain });
}
var POLICY_ROOT_MAX_LIFETIME_SECONDS3 = 31 * 24 * 60 * 60;
function verifyCompactUcanAuthorization(authorization, expectedCid) {
  if (/\s/.test(authorization)) throw new TypeError("compact Authorization contains whitespace");
  const segments = authorization.split(".");
  if (segments.length !== 3 || segments.some((segment) => segment.length === 0)) throw new TypeError("compact Authorization must contain three segments");
  const [headerSegment, payloadSegment, signatureSegment] = segments;
  const headerBytes = fromBase64Url3(headerSegment);
  const payloadBytes = fromBase64Url3(payloadSegment);
  const signature = fromBase64Url3(signatureSegment);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const header = JSON.parse(decoder.decode(headerBytes));
  const payload = JSON.parse(decoder.decode(payloadBytes));
  if (canonicalize2(header) !== decoder.decode(headerBytes) || canonicalize2(payload) !== decoder.decode(payloadBytes)) throw new TypeError("compact Authorization JSON is not canonical");
  assertExactKeys(header, ["alg", "jwk", "typ", "ucv"], "protected header");
  const jwk = object(header.jwk, "protected JWK");
  assertExactKeys(jwk, ["alg", "crv", "kty", "x"], "protected JWK");
  if (header.alg !== "EdDSA" || header.typ !== "JWT" || header.ucv !== "0.10.0" || jwk.alg !== "EdDSA" || jwk.crv !== "Ed25519" || jwk.kty !== "OKP" || typeof jwk.x !== "string") throw new TypeError("compact Authorization header is invalid");
  assertExactKeys(payload, ["att", "aud", "exp", "fct", "iss", "nbf", "nnc", "prf"], "UCAN payload");
  if (typeof payload.iss !== "string" || typeof payload.aud !== "string" || typeof payload.nnc !== "string" || !Number.isInteger(payload.nbf) || !Number.isInteger(payload.exp) || payload.nbf >= payload.exp || !Array.isArray(payload.prf) || payload.prf.some((proof) => typeof proof !== "string") || !Array.isArray(payload.fct) || payload.fct.length !== 1) throw new TypeError("compact Authorization payload is invalid");
  const principal = payload.iss.split("#", 1)[0];
  const publicKey = ed25519PublicKeyFromDidKey(principal);
  if (!equal(publicKey, fromBase64Url3(jwk.x))) throw new TypeError("compact Authorization JWK does not bind issuer");
  if (!ed25519.verify(signature, new TextEncoder().encode(`${headerSegment}.${payloadSegment}`), publicKey, { zip215: false })) throw new TypeError("compact Authorization signature is invalid");
  const cid2 = CID3.createV1(85, create3(30, blake3(new TextEncoder().encode(authorization)))).toString();
  if (expectedCid !== void 0 && cid2 !== expectedCid) throw new TypeError("compact Authorization CID mismatch");
  return { authorization, cid: cid2, header, payload };
}
function object(value, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new TypeError(`${label} must be an object`);
  return value;
}
function assertExactKeys(value, keys, label) {
  if (Object.keys(value).length !== keys.length || Object.keys(value).some((key) => !keys.includes(key))) throw new TypeError(`${label} has unknown or missing fields`);
}
function equal(left, right) {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}
var ED25519_VERIFY_OPTS2 = { zip215: false };
var ENVELOPE_V2_SIGNATURE_DOMAIN = "xyz.tinycloud.share/envelope/v2\0";
var ENVELOPE_V3_SIGNATURE_DOMAIN = "xyz.tinycloud.share/envelope/v3\0";
var POLICY_V1_SIGNATURE_DOMAIN = "xyz.tinycloud.policy/policy/v1\0";
var POLICY_V2_SIGNATURE_DOMAIN = "xyz.tinycloud.policy/policy/v2\0";
var CONTENT_SOURCE_V1_DOMAIN = "xyz.tinycloud.policy/ContentSource/v1\0";
var POLICY_CAPABILITY_V1_DOMAIN = "xyz.tinycloud.policy/PolicyCapability/v1\0";
var NATIVE_PROJECTION_V1_DOMAIN = "xyz.tinycloud.policy/NativeProjection/v1\0";
var ATTESTED_ENFORCER_V2_DOMAIN = "xyz.tinycloud.policy/AttestedEnforcerBinding/v2\0";
function signingBytesV2(unsigned) {
  const domain = utf8Bytes3(ENVELOPE_V2_SIGNATURE_DOMAIN);
  const body = utf8Bytes3(canonicalize2(unsigned));
  const bytes3 = new Uint8Array(domain.length + body.length);
  bytes3.set(domain);
  bytes3.set(body, domain.length);
  return bytes3;
}
function signingBytesV3(unsigned) {
  const domain = utf8Bytes3(ENVELOPE_V3_SIGNATURE_DOMAIN);
  const body = utf8Bytes3(canonicalize2(unsigned));
  const bytes3 = new Uint8Array(domain.length + body.length);
  bytes3.set(domain);
  bytes3.set(body, domain.length);
  return bytes3;
}
function verifyEnvelopeV2SignatureOnly(envelope) {
  const parsed = shareEnvelopeV2Schema3.parse(envelope);
  const { signature, ...unsigned } = parsed;
  return ed25519.verify(fromBase64Url3(signature.value), signingBytesV2(unsigned), ed25519PublicKeyFromDidKey(signature.signerDid), ED25519_VERIFY_OPTS2);
}
async function verifyEnvelopeV2(envelope, options) {
  const parsed = shareEnvelopeV2Schema3.parse(envelope);
  if (parsed.signature.signerDid !== options.expectedSignerDid || !verifyEnvelopeV2SignatureOnly(parsed)) return false;
  if (parsed.authorizationTarget.kind === "policy") return await computeCid(fromBase64Url3(parsed.authorizationTarget.policyBytes)) === parsed.authorizationTarget.policyCid;
  return true;
}
function verifyEnvelopeV3SignatureOnly(envelope) {
  const parsed = shareEnvelopeV3Schema3.parse(envelope);
  const { signature, ...unsigned } = parsed;
  return ed25519.verify(fromBase64Url3(signature.value), sha2562(signingBytesV3(unsigned)), ed25519PublicKeyFromDidKey(signature.signerDid), ED25519_VERIFY_OPTS2);
}
async function verifyEnvelopeV3(envelope, options) {
  const parsed = shareEnvelopeV3Schema3.parse(envelope);
  if (parsed.signature.signerDid !== options.expectedSignerDid || parsed.signature.signerDid !== parsed.policy.ownerDid || !verifyEnvelopeV3SignatureOnly(parsed)) return false;
  const { policy } = parsed;
  const unsignedPolicy = { ...policy };
  delete unsignedPolicy.policyId;
  delete unsignedPolicy.signature;
  const policySignatureDomain = policy.schema === "xyz.tinycloud.policy/policy/v2" ? POLICY_V2_SIGNATURE_DOMAIN : POLICY_V1_SIGNATURE_DOMAIN;
  const policyDigest = sha2562(new TextEncoder().encode(`${policySignatureDomain}${canonicalize2(unsignedPolicy)}`));
  const policySignature = policy.signature;
  if (policySignature.suite !== "Ed25519" || policySignature.signerDid !== policy.ownerDid) return false;
  let policyPublicKey;
  let policySignatureBytes;
  try {
    policyPublicKey = ed25519PublicKeyFromDidKey(policy.ownerDid);
    policySignatureBytes = fromBase64Url3(policySignature.value);
  } catch {
    return false;
  }
  if (policySignatureBytes.length !== 64 || !ed25519.verify(policySignatureBytes, policyDigest, policyPublicKey, ED25519_VERIFY_OPTS2)) return false;
  const policyIdDigest = policyDigest;
  if (policy.policyId !== `pol_${base32Lower(policyIdDigest)}`) return false;
  const policyBytes = new TextEncoder().encode(canonicalize2(policy));
  if (await computeCid(policyBytes) !== parsed.policyCid) return false;
  const sourceDigest = sha2562(new TextEncoder().encode(`${CONTENT_SOURCE_V1_DOMAIN}${canonicalize2(policy.contentSource)}`));
  if (hex(sourceDigest) !== parsed.contentSourceDigestHex) return false;
  const sortedCapabilities = [...policy.capabilityCeiling].sort((left, right) => canonicalize2(left).localeCompare(canonicalize2(right)));
  const capabilityCeilingHashHex = hex(sha2562(new TextEncoder().encode(`${POLICY_CAPABILITY_V1_DOMAIN}${canonicalize2(sortedCapabilities)}`)));
  const nativeProjection2 = sortedCapabilities.map((capability) => capability.kind === "encryption" ? { service: "tinycloud.encryption", space: capability.resource, path: capability.resource, actions: [capability.action] } : { service: "tinycloud.kv", space: capability.resource.slice(0, capability.resource.indexOf("/kv/")), path: capability.resource.split("/kv/")[1], actions: [...capability.actions], caveat: { type: "xyz.tinycloud.resource/selector", kind: capability.selector, value: capability.resource } }).sort((left, right) => canonicalize2(left).localeCompare(canonicalize2(right)));
  const nativeProjectionHashHex = hex(sha2562(new TextEncoder().encode(`${NATIVE_PROJECTION_V1_DOMAIN}${canonicalize2(nativeProjection2)}`)));
  const expectedAttenuation = Object.fromEntries(sortedCapabilities.map((capability) => capability.kind === "encryption" ? [capability.resource, { [capability.action]: [{}] }] : [capability.resource, Object.fromEntries(capability.actions.map((action) => [action, [{ kind: capability.selector, type: "xyz.tinycloud.resource/selector", value: capability.resource }]]))]));
  const kv = policy.capabilityCeiling.find((capability) => capability.kind === "kv");
  const expectedKvActions = parsed.actions.flatMap((action) => action === "read" ? ["tinycloud.kv/get", "tinycloud.kv/metadata"] : action === "list" ? ["tinycloud.kv/list"] : ["tinycloud.kv/put"]);
  const marker = parsed.contentSource.kvResource.indexOf("/kv/");
  const resourceSpace = marker < 1 ? "" : parsed.contentSource.kvResource.slice(0, marker);
  const resourcePath = marker < 1 ? "" : parsed.contentSource.kvResource.slice(marker + 4);
  if (parsed.shareId !== parsed.contentSource.shareId || resourceSpace !== parsed.target.spaceId || resourcePath !== parsed.resource.path.replace(/\/$/, "") || parsed.resource.kind !== parsed.contentSource.selector || kv?.kind !== "kv" || expectedKvActions.some((action) => !kv.actions.includes(action)) || parsed.encryptionNetwork !== parsed.contentSource.encryptionNetwork || parsed.contentSource.keyVersion <= 0 || policy.expiresAt !== void 0 && Date.parse(parsed.expiry) > Date.parse(policy.expiresAt)) return false;
  const binding = parsed.attestedEnforcerBinding;
  const { signature: bindingSignature, ...unsignedBinding } = binding;
  const expectedBindingDigestHex = hex(sha2562(new TextEncoder().encode(canonicalize2({ enforcerDid: binding.enforcerDid, nodeAudience: binding.nodeAudience }))));
  if (binding.nodeAudience !== parsed.target.nodeAudience || binding.attestationBindingDigestHex !== expectedBindingDigestHex || bindingSignature.signerDid !== binding.nodeAudience || bindingSignature.suite !== "Ed25519" || Date.parse(binding.issuedAt) > Date.now() || Date.parse(binding.expiresAt) <= Date.now() || Date.parse(binding.expiresAt) < Date.parse(parsed.expiry)) return false;
  try {
    const digest3 = sha2562(new TextEncoder().encode(`${ATTESTED_ENFORCER_V2_DOMAIN}${canonicalize2(unsignedBinding)}`));
    if (!ed25519.verify(fromBase64Url3(bindingSignature.value), digest3, ed25519PublicKeyFromDidKey(binding.nodeAudience), ED25519_VERIFY_OPTS2)) return false;
  } catch {
    return false;
  }
  if (parsed.policyRoot.role !== "policy-authority" || parsed.enforcementRoot.role !== "policy-enforcement" || parsed.policyRoot.cid === parsed.enforcementRoot.cid) return false;
  try {
    const policyRoot = verifyCompactUcanAuthorization(parsed.policyRoot.authorization, parsed.policyRoot.cid);
    const enforcementRoot = verifyCompactUcanAuthorization(parsed.enforcementRoot.authorization, parsed.enforcementRoot.cid);
    const policyFact = policyRoot.payload.fct[0];
    const enforcementFact = enforcementRoot.payload.fct[0];
    const common = ["ownerDid", "policyId", "policyDigestHex", "policyCid", "contentSourceDigestHex", "capabilityCeilingHashHex", "nativeProjectionHashHex", "nodeAudience"];
    const policyKeys = [...common, "role", "mode"];
    const enforcementKeys = [...policyKeys, "enforcerDid"];
    if (Object.keys(policyFact).length !== policyKeys.length || policyKeys.some((key) => !(key in policyFact)) || Object.keys(enforcementFact).length !== enforcementKeys.length || enforcementKeys.some((key) => !(key in enforcementFact)) || policyRoot.payload.prf.length !== 0 || enforcementRoot.payload.prf.length !== 0 || policyRoot.payload.iss.split("#", 1)[0] !== policy.ownerDid || enforcementRoot.payload.iss.split("#", 1)[0] !== policy.ownerDid || policyRoot.payload.nbf !== enforcementRoot.payload.nbf || policyRoot.payload.exp !== enforcementRoot.payload.exp || canonicalize2(policyRoot.payload.att) !== canonicalize2(expectedAttenuation) || canonicalize2(enforcementRoot.payload.att) !== canonicalize2(expectedAttenuation) || policyFact.role !== "policy-authority" || policyFact.mode !== "policy-source" || "enforcerDid" in policyFact || enforcementFact.role !== "policy-enforcement" || enforcementFact.mode !== "conditional-mint" || policyRoot.payload.aud !== `did:tinycloud:policy:${hex(policyIdDigest)}` || enforcementRoot.payload.aud !== binding.enforcerDid || enforcementFact.enforcerDid !== binding.enforcerDid || common.some((key) => policyFact[key] !== enforcementFact[key]) || policyFact.ownerDid !== policy.ownerDid || policyFact.policyId !== policy.policyId || policyFact.policyDigestHex !== hex(policyIdDigest) || policyFact.policyCid !== parsed.policyCid || policyFact.contentSourceDigestHex !== parsed.contentSourceDigestHex || policyFact.capabilityCeilingHashHex !== capabilityCeilingHashHex || policyFact.nativeProjectionHashHex !== nativeProjectionHashHex || policyFact.nodeAudience !== binding.nodeAudience || policyRoot.payload.exp * 1e3 < Date.parse(parsed.expiry)) return false;
  } catch {
    return false;
  }
  return true;
}
function hex(bytes3) {
  return [...bytes3].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function base32Lower(bytes3) {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  let output = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes3) {
    buffer = buffer << 8 | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[buffer >>> bits - 5 & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[buffer << 5 - bits & 31];
  return output;
}
var KEY_LENGTH2 = 32;
function assertCanonicalCid(cidString) {
  const cid2 = CID3.parse(cidString);
  if (cid2.version !== 1 || cid2.code !== code3 || cid2.multihash.code !== 18 || // sha2-256 (0x12) only, at the link layer too
  cid2.toString() !== cidString) {
    throw new TypeError(`not a canonical CIDv1 raw sha2-256 base32 CID: ${cidString}`);
  }
}
function parseShareUrl(url, options = {}) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") {
    throw new TypeError(`share URL must be https, got ${parsed.protocol}`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new TypeError("share URL must not carry userinfo");
  }
  if (parsed.search !== "") {
    throw new TypeError("share URL must not have a query string");
  }
  if (options.expectedOrigin !== void 0) {
    if (!isCanonicalHttpsOrigin3(options.expectedOrigin)) {
      throw new TypeError(
        `expectedOrigin must be a canonical https origin, got ${options.expectedOrigin}`
      );
    }
    if (parsed.origin !== options.expectedOrigin) {
      throw new TypeError(
        `share URL origin ${parsed.origin} does not match expected ${options.expectedOrigin}`
      );
    }
  }
  const match = /^\/s\/([a-z2-7]+)$/.exec(parsed.pathname);
  if (!match || match[1] === void 0) {
    throw new TypeError(`not a share URL path: ${parsed.pathname}`);
  }
  const ciphertextCid = match[1];
  assertCanonicalCid(ciphertextCid);
  if (!parsed.hash.startsWith("#k=")) {
    throw new TypeError("share URL is missing the #k= key fragment");
  }
  const key32 = fromBase64Url3(parsed.hash.slice("#k=".length));
  if (key32.length !== KEY_LENGTH2) {
    throw new TypeError(`fragment key must be ${KEY_LENGTH2} bytes, got ${key32.length}`);
  }
  return { ciphertextCid, key32 };
}
var REDIRECT_STATUSES = /* @__PURE__ */ new Set([301, 302, 303, 307, 308]);
async function fetchWithoutRedirect(fetchFn, input, init = {}) {
  const response = await fetchFn(input, { ...init, redirect: "manual" });
  if (response.type === "opaqueredirect" || REDIRECT_STATUSES.has(response.status)) {
    void response.body?.cancel().catch(() => void 0);
    throw new TypeError("the request was answered with a redirect");
  }
  return response;
}
var ARTIFACT_ROOT2 = "artifacts";
function parseArtifactVersionPath2(path) {
  const match = /^artifacts\/([a-z0-9][a-z0-9_-]{2,62})\/versions\/([1-9][0-9]{0,14})\/([^/]+)$/.exec(path);
  if (match === null) return void 0;
  return { artifactId: match[1], version: Number(match[2]), file: match[3] };
}
var ArtifactPinError = class extends Error {
  code;
  /** The code is the message: stable, short, and what callers and tests match on. */
  constructor(code32) {
    super(code32);
    this.name = "ArtifactPinError";
    this.code = code32;
  }
};
function artifactBindingView(envelope) {
  return {
    ...envelope.artifactPin === void 0 ? {} : { artifactPin: envelope.artifactPin },
    target: envelope.target,
    contentSource: envelope.contentSource,
    resource: envelope.resource,
    actions: envelope.actions,
    policyKvActions: envelope.policy.capabilityCeiling.flatMap((capability) => capability.kind === "kv" ? capability.actions : [])
  };
}
function sourcePath(view) {
  const resource = view.contentSource.kvResource;
  const marker = "/kv/";
  const at = resource.indexOf(marker);
  if (at <= 0 || resource.slice(0, at) !== view.target.spaceId) {
    throw new ArtifactPinError("pin-source-mismatch");
  }
  return resource.slice(at + marker.length);
}
function assertArtifactBinding(view, expected = {}) {
  const pin = view.artifactPin;
  const path = sourcePath(view);
  const inArtifacts = path === ARTIFACT_ROOT2 || path.startsWith(`${ARTIFACT_ROOT2}/`);
  if (!inArtifacts) {
    if (pin !== void 0) throw new ArtifactPinError("pin-source-mismatch");
    return void 0;
  }
  if (pin === void 0) throw new ArtifactPinError("missing-pin");
  const parsed = parseArtifactVersionPath2(path);
  if (parsed === void 0) throw new ArtifactPinError("unsupported-artifact-path");
  const file = pin.files[0];
  const source = view.contentSource;
  if (
    // The stored ciphertext of one file: bounded like content (100 MiB) plus the envelope's own framing.
    file.bytes > 128 * 1024 * 1024 || pin.artifactId !== parsed.artifactId || pin.version !== parsed.version || file.path !== parsed.file || view.resource.kind !== "exact" || view.resource.path !== path || source.selector !== "exact" || source.mode !== "immutable" || source.initialCiphertextDigestHex !== file.sha256
  ) {
    throw new ArtifactPinError("pin-source-mismatch");
  }
  if (view.actions.includes("edit") || view.policyKvActions.includes("tinycloud.kv/put")) {
    throw new ArtifactPinError("pinned-share-writable");
  }
  if (expected.artifactId !== void 0 && expected.artifactId !== pin.artifactId || expected.version !== void 0 && expected.version !== pin.version) {
    throw new ArtifactPinError("expectation-mismatch");
  }
  return pin;
}
function verifyArtifactShare(envelope, options) {
  if (envelope.signature.signerDid !== options.expectedOwnerDid) {
    throw new ArtifactPinError("wrong-signer");
  }
  let valid;
  try {
    valid = verifyEnvelopeV3SignatureOnly(envelope) && envelope.policy.ownerDid === options.expectedOwnerDid;
  } catch {
    valid = false;
  }
  if (!valid) throw new ArtifactPinError("bad-signature");
  return assertArtifactBinding(artifactBindingView(envelope), options.expected);
}
var SHARE_RESULT_VERSION = 1;
var DEFAULT_MAX_SEALED_BLOB_BYTES = 100 * 1024 * 1024 + 29;
var DEFAULT_MAX_CONTENT_BLOB_BYTES = DEFAULT_MAX_SEALED_BLOB_BYTES;
var ShareReceiveError = class extends Error {
  code;
  details;
  constructor(code32, message, details) {
    super(message);
    this.name = "ShareReceiveError";
    this.code = code32;
    this.details = details;
  }
  toJSON() {
    return { protocol: "tinycloud-share", version: SHARE_RESULT_VERSION, error: { code: this.code } };
  }
};
function metadataFor(envelope, origin) {
  const kind = envelope.recipientMatcher.kind === "recipientDid" ? "recipientDid" : envelope.recipientMatcher.kind === "exactEmail" ? "email" : envelope.recipientMatcher.kind === "emailDomain" ? "emailDomain" : "bearer";
  return {
    protocol: "tinycloud-share",
    version: 1,
    shareId: envelope.shareId,
    origin,
    target: { ...envelope.target, kind },
    resource: { ...envelope.resource },
    actions: [...envelope.actions],
    expiresAt: envelope.expiry,
    display: {
      ...envelope.display.senderName === void 0 ? {} : { senderName: envelope.display.senderName },
      ...envelope.display.filename === void 0 ? {} : { filename: envelope.display.filename },
      ...envelope.display.mode === void 0 ? {} : { mode: envelope.display.mode }
    },
    ...envelope.version === 3 && envelope.artifactPin !== void 0 ? { artifact: { id: envelope.artifactPin.artifactId, version: envelope.artifactPin.version } } : {}
  };
}
function receiveErrorFor(error) {
  switch (error.code) {
    case "origin_not_trusted":
      return new ShareReceiveError("origin-mismatch", "share link origin is not trusted");
    case "body_over_cap":
    case "response_too_large":
      return new ShareReceiveError("max-bytes-exceeded", "sealed policy envelope exceeds the size limit");
    case "body_hash_mismatch":
    case "link_cid_mismatch":
      return new ShareReceiveError("cid-mismatch", "sealed envelope bytes do not match the link CID");
    case "body_open_failed":
      return new ShareReceiveError("decrypt-failed", "share envelope could not be opened");
    case "gone":
    case "expired":
      return new ShareReceiveError("expired", "share link has expired, was deleted, or never existed");
    case "bad_signature":
    case "issuer_binding_mismatch":
      return new ShareReceiveError("signature-invalid", "share link signature is invalid");
    case "service_refused":
    case "service_unavailable":
    case "invalid_response":
      return new ShareReceiveError("fetch-failed", "share link could not be fetched");
    case "not_a_url":
    case "not_https":
    case "userinfo":
    case "not_canonical":
    case "query_present":
    case "removed_version":
    case "path_grammar":
    case "fragment_grammar":
    case "key_noncanonical":
    case "cid_grammar":
    case "record_encoding":
    case "record_json":
    case "record_not_canonical":
    case "type_path_mismatch":
    case "full_non_share":
      return new ShareReceiveError("invalid-link", "share link format is invalid");
    default:
      return new ShareReceiveError("envelope-invalid", "share envelope is invalid");
  }
}
async function resolvePolicyShare(link2, options) {
  options.signal?.throwIfAborted();
  let url;
  try {
    url = new URL(link2);
  } catch {
    throw new ShareReceiveError("invalid-link", "share link format is invalid");
  }
  const links = await import("./links-UC4KTY2V.js");
  let resolved;
  try {
    resolved = await links.resolveLink(link2, {
      trustedOrigins: [options.expectedOrigin ?? url.origin],
      apiOrigin: options.apiOrigin ?? links.DEFAULT_LINKS_API_ORIGIN,
      fetch: ((input, init) => fetchWithoutRedirect(options.fetch ?? globalThis.fetch, input, init)),
      ...options.signal === void 0 ? {} : { signal: options.signal },
      now: options.now?.() ?? Date.now()
    });
  } catch (error) {
    options.signal?.throwIfAborted();
    throw error instanceof links.LinkError ? receiveErrorFor(error) : error;
  }
  if (resolved.type !== "share") throw new ShareReceiveError("invalid-link", "share link is not a share");
  const limit = options.maxSealedBlobBytes ?? DEFAULT_MAX_SEALED_BLOB_BYTES;
  if (!Number.isSafeInteger(limit) || limit <= 0 || resolved.body.byteLength > limit) throw new ShareReceiveError("max-bytes-exceeded", "sealed policy envelope exceeds the configured byte limit");
  const cid2 = resolved.header.bodyCid;
  options.signal?.throwIfAborted();
  let envelope;
  try {
    const encoded = new TextDecoder("utf-8", { fatal: true }).decode(resolved.plaintext);
    if (canonicalize2(resolved.value) !== encoded) throw new Error("non-canonical envelope");
    envelope = shareEnvelopeV3Schema3.parse(resolved.value);
  } catch {
    throw new ShareReceiveError("envelope-invalid", "share envelope is invalid");
  }
  try {
    if (!await verifyEnvelopeV3(envelope, { expectedSignerDid: envelope.policy.ownerDid })) throw new Error("signature");
  } catch {
    throw new ShareReceiveError("signature-invalid", "share signature is invalid");
  }
  try {
    verifyArtifactShare(envelope, { expectedOwnerDid: envelope.policy.ownerDid });
  } catch (error) {
    if (!(error instanceof ArtifactPinError)) throw error;
    throw new ShareReceiveError("envelope-invalid", `share artifact pin is invalid (${error.code})`);
  }
  options.signal?.throwIfAborted();
  const expiry = Date.parse(envelope.expiry);
  if (!Number.isFinite(expiry)) throw new ShareReceiveError("envelope-invalid", "share expiry is invalid");
  if (expiry <= (options.now?.() ?? Date.now())) throw new ShareReceiveError("expired", "share has expired", { expiresAt: envelope.expiry });
  options.onResolvedAddressedEnvelope?.(envelope, cid2);
  return { envelope, origin: url.origin, cid: cid2 };
}
async function resolveLegacyV2(link2, options) {
  let parsed;
  try {
    parsed = parseShareUrl(link2, { ...options.expectedOrigin === void 0 ? {} : { expectedOrigin: options.expectedOrigin } });
  } catch {
    throw new ShareReceiveError("invalid-link", "legacy share link format is invalid");
  }
  try {
    options.signal?.throwIfAborted();
    const origin = new URL(link2).origin;
    const limit = options.maxSealedBlobBytes ?? DEFAULT_MAX_SEALED_BLOB_BYTES;
    if (!Number.isSafeInteger(limit) || limit <= 0) throw new ShareReceiveError("max-bytes-exceeded", "sealed envelope limit is invalid");
    let sealed;
    if (options.fetchBlob !== void 0) {
      try {
        sealed = await options.fetchBlob({ origin, cid: parsed.ciphertextCid, ...options.signal === void 0 ? {} : { signal: options.signal } });
      } catch {
        throw new ShareReceiveError("fetch-failed", "legacy registry unavailable");
      }
    } else {
      if (options.registryBaseUrl === void 0) throw new ShareReceiveError("fetch-failed", "legacy registry is required");
      const response = await fetchWithoutRedirect(options.fetch ?? globalThis.fetch, `${options.registryBaseUrl.replace(/\/+$/, "")}/ipfs/${parsed.ciphertextCid}?format=raw`, {
        headers: { accept: "application/vnd.ipld.raw" },
        ...options.signal === void 0 ? {} : { signal: options.signal }
      });
      if (!response.ok) throw new ShareReceiveError("fetch-failed", "legacy registry unavailable");
      if (Number(response.headers.get("content-length")) > limit) throw new ShareReceiveError("max-bytes-exceeded", "sealed envelope exceeds the size limit");
      const reader = response.body?.getReader();
      if (reader === void 0) throw new ShareReceiveError("fetch-failed", "legacy registry returned no body");
      const chunks = [];
      let length32 = 0;
      for (; ; ) {
        const part = await reader.read();
        if (part.done) break;
        length32 += part.value.length;
        if (length32 > limit) {
          await reader.cancel();
          throw new ShareReceiveError("max-bytes-exceeded", "sealed envelope exceeds the size limit");
        }
        chunks.push(part.value);
      }
      sealed = new Uint8Array(length32);
      let offset = 0;
      for (const chunk of chunks) {
        sealed.set(chunk, offset);
        offset += chunk.length;
      }
    }
    options.signal?.throwIfAborted();
    if (!(sealed instanceof Uint8Array) || sealed.length > limit) throw new ShareReceiveError("max-bytes-exceeded", "sealed envelope exceeds the size limit");
    if (await computeCid(sealed) !== parsed.ciphertextCid) throw new ShareReceiveError("cid-mismatch", "legacy envelope CID does not match");
    let plaintext;
    try {
      plaintext = await open(sealed, parsed.key32);
    } catch {
      throw new ShareReceiveError("decrypt-failed", "legacy envelope could not be opened");
    }
    let envelope;
    try {
      const encoded = new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
      const value = JSON.parse(encoded);
      if (canonicalize2(value) !== encoded) throw new Error("non-canonical envelope");
      envelope = shareEnvelopeV2Schema3.parse(value);
    } catch {
      throw new ShareReceiveError("envelope-invalid", "legacy envelope is invalid");
    }
    return { envelope, origin, cid: parsed.ciphertextCid };
  } finally {
    parsed.key32.fill(0);
  }
}
function evidenceMatchesV2(envelope, evidence) {
  const actions = new Set(evidence.actions.map((action) => action === "read" ? "tinycloud.kv/get" : action === "list" ? "tinycloud.kv/list" : action === "edit" ? "tinycloud.kv/put" : action));
  const resourceCovers = evidence.resource.kind === "exact" ? envelope.resource.kind === "exact" && evidence.resource.path === envelope.resource.path : envelope.resource.path === evidence.resource.path || envelope.resource.path.startsWith(evidence.resource.path.endsWith("/") ? evidence.resource.path : `${evidence.resource.path}/`);
  return envelope.authorizationTarget.kind === "policy" && evidence.policyCid === envelope.authorizationTarget.policyCid && evidence.signerDid === envelope.signature.signerDid && evidence.registrationCid.length > 0 && evidence.shareId === envelope.shareId && canonicalize2(evidence.recipientMatcher) === canonicalize2(envelope.recipientMatcher) && canonicalize2(evidence.target) === canonicalize2(envelope.target) && resourceCovers && envelope.actions.every((action) => actions.has(action === "read" ? "tinycloud.kv/get" : action === "list" ? "tinycloud.kv/list" : "tinycloud.kv/put")) && canonicalize2(evidence.contentSource) === canonicalize2(envelope.contentSource) && evidence.contentSourceDigest === envelope.contentSourceDigest && evidence.delegationCid === envelope.delegationCid && evidence.authorityMaterialHandle === envelope.authorityMaterialHandle && evidence.authorityMaterialDigest === envelope.authorityMaterialDigest && evidence.expiresAt === envelope.expiry && Number.isFinite(Date.parse(evidence.expiresAt)) && Date.parse(evidence.expiresAt) === Date.parse(envelope.expiry);
}
async function verifyLegacyV2(envelope, options) {
  try {
    if (!await verifyEnvelopeV2(envelope, { expectedSignerDid: envelope.signature.signerDid })) throw new Error("signature");
  } catch {
    throw new ShareReceiveError("signature-invalid", "legacy envelope signature is invalid");
  }
  const expiry = Date.parse(envelope.expiry);
  if (!Number.isFinite(expiry)) throw new ShareReceiveError("envelope-invalid", "legacy share expiry is invalid");
  if (expiry <= (options.now?.() ?? Date.now())) throw new ShareReceiveError("expired", "legacy share has expired", { expiresAt: envelope.expiry });
  if (envelope.authorizationTarget.kind === "policy") {
    if (options.trustedPolicyAuthority === void 0) throw new ShareReceiveError("envelope-invalid", "a legacy policy authority is required");
    let evidence;
    try {
      evidence = await options.trustedPolicyAuthority.resolve({ policyCid: envelope.authorizationTarget.policyCid, envelope });
    } catch {
    }
    if (evidence === void 0 || !evidenceMatchesV2(envelope, evidence)) throw new ShareReceiveError("capability-invalid", "legacy policy evidence does not match");
    if (options.trustedSignerDid !== void 0 && options.trustedSignerDid !== evidence.signerDid) throw new ShareReceiveError("signature-invalid", "legacy signer is not trusted");
  } else if (options.trustedSignerDid === void 0 || options.trustedSignerDid !== envelope.signature.signerDid || envelope.authorizationTarget.kind === "recipientDid" && envelope.recipientMatcher.kind === "recipientDid" && envelope.authorizationTarget.did !== envelope.recipientMatcher.value) {
    throw new ShareReceiveError("capability-invalid", "legacy recipient authority does not match");
  }
}
async function inspectShare(link2, options = {}) {
  if (isLegacyV2Link(link2)) {
    const legacy = await resolveLegacyV2(link2, options);
    await verifyLegacyV2(legacy.envelope, options);
    options.onResolvedAddressedEnvelope?.(legacy.envelope, legacy.cid);
    return { metadata: metadataFor(legacy.envelope, legacy.origin), link: { origin: legacy.origin, cid: legacy.cid, kind: "compact" } };
  }
  const resolved = await resolvePolicyShare(link2, options);
  return { metadata: metadataFor(resolved.envelope, resolved.origin), link: { origin: resolved.origin, cid: resolved.cid, kind: "policy" } };
}
async function receiveShare(link2, options = {}) {
  if (isLegacyV2Link(link2)) return receiveLegacyV2(link2, options);
  const resolved = await resolvePolicyShare(link2, options);
  return { state: "authorization-required", method: resolved.envelope.recipientMatcher.kind === "recipientDid" ? "openkey-device" : "email-claim" };
}
function isLegacyV2Link(link2) {
  try {
    const url = new URL(link2);
    return /^\/s\/bafkrei[a-z2-7]{52}$/.test(url.pathname) && url.hash.startsWith("#k=");
  } catch {
    return false;
  }
}
async function receiveLegacyV2(link2, options) {
  const resolved = await resolveLegacyV2(link2, options);
  const { envelope } = resolved;
  await verifyLegacyV2(envelope, options);
  options.onResolvedAddressedEnvelope?.(envelope, resolved.cid);
  const method = envelope.recipientMatcher.kind === "recipientDid" ? "openkey-device" : "email-claim";
  if (options.authorization === void 0) return { state: "authorization-required", method };
  const result = options.authorizationResumeToken === void 0 ? await options.authorization.begin({ envelope, method }) : await options.authorization.resume({
    envelope,
    method,
    resumeToken: options.authorizationResumeToken,
    ...options.authorizationProof === void 0 ? {} : { proof: options.authorizationProof }
  });
  if (result.state === "authorization-required") return result;
  if (result.state === "denied") throw new ShareReceiveError("authorization-denied", "legacy share authorization was denied");
  if (result.value === null || typeof result.value !== "object" || !(result.value.bytes instanceof Uint8Array) || result.value.proof === void 0 || options.authorization.verifyResult === void 0) {
    throw new ShareReceiveError("content-integrity-failed", "legacy content lacks a verifiable proof");
  }
  const authorized = result.value;
  try {
    if (!await options.authorization.verifyResult({ envelope, value: authorized, proof: authorized.proof })) throw new Error("proof");
  } catch {
    throw new ShareReceiveError("content-integrity-failed", "legacy content proof is invalid");
  }
  const bytes3 = authorized.bytes.slice();
  if (bytes3.length > (options.maxContentBlobBytes ?? DEFAULT_MAX_CONTENT_BLOB_BYTES)) throw new ShareReceiveError("max-bytes-exceeded", "legacy content exceeds the size limit");
  const bodyDigest = toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes3)));
  if (authorized.bodyDigest !== bodyDigest || authorized.contentSourceDigest !== envelope.contentSourceDigest || authorized.binding.shareId !== envelope.shareId || authorized.binding.delegationCid !== envelope.delegationCid || authorized.binding.authorityMaterialHandle !== envelope.authorityMaterialHandle || authorized.binding.authorityMaterialDigest !== envelope.authorityMaterialDigest || authorized.binding.resource.kind !== envelope.resource.kind || authorized.binding.resource.path !== envelope.resource.path || authorized.binding.action !== void 0 && !envelope.actions.some((action) => action === authorized.binding.action || `tinycloud.kv/${action}` === authorized.binding.action) || envelope.metadata.byteLength !== void 0 && envelope.metadata.byteLength !== bytes3.length) {
    throw new ShareReceiveError("content-integrity-failed", "legacy content binding does not match");
  }
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes3);
  } catch {
  }
  return { metadata: metadataFor(envelope, resolved.origin), link: { origin: resolved.origin, cid: resolved.cid, kind: "compact" }, bytes: bytes3, ...text === void 0 ? {} : { text } };
}
var SHARE_CONTENT_LIMIT = 95 * 1024 * 1024;
var SHARE_PUBLISH_RESULT_VERSION = 1;
var DEFAULT_SHARE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1e3;
function redactPublishedShare(result) {
  return {
    protocol: "tinycloud-share",
    version: SHARE_PUBLISH_RESULT_VERSION,
    link: { ...result.link },
    metadata: {
      protocol: "tinycloud-share",
      version: 1,
      shareId: result.metadata.shareId,
      origin: result.metadata.origin,
      target: { ...result.metadata.target },
      resource: { ...result.metadata.resource },
      actions: [...result.metadata.actions],
      ...result.metadata.expiryClamped === void 0 ? {} : { expiryClamped: result.metadata.expiryClamped },
      expiresAt: result.metadata.expiresAt,
      ...result.metadata.renewal === void 0 ? {} : { renewal: { ...result.metadata.renewal } },
      display: { ...result.metadata.display }
    }
  };
}
var SharePublishError = class extends Error {
  code;
  constructor(code32, message) {
    super(message);
    this.name = "SharePublishError";
    this.code = code32;
  }
};
var AddressedContentSourceError = class extends TypeError {
  code;
  constructor(code32, message) {
    super(message);
    this.name = "AddressedContentSourceError";
    this.code = code32;
  }
};
var SHARE_ID = /^[a-z0-9][a-z0-9_-]{15,63}$/;
var NETWORK = /^urn:tinycloud:encryption:(.+):default$/;
var OWNER_PKH = /^did:pkh:eip155:([1-9][0-9]*):(0x[0-9a-fA-F]{40})$/;
var OWNER_KEY = /^did:key:[A-Za-z0-9]+$/;
var ENVELOPE_FIELDS = ["v", "networkId", "keyPath", "alg", "keyVersion", "encryptedSymmetricKey", "encryptedSymmetricKeyHash", "ciphertext", "aad", "metadata"];
var ENVELOPE_ALGS = ["x25519-mlkem768-hkdf-aes256gcm/v3"];
var HEX_DIGEST = /^[0-9a-f]{64}$/;
var BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
var textEncoder = new TextEncoder();
function hex2(bytes3) {
  return [...bytes3].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function checksumAddress(address) {
  const lower = address.toLowerCase().slice(2);
  const hash = keccak_256(textEncoder.encode(lower));
  let out = "0x";
  for (let index = 0; index < lower.length; index++) {
    const nibble = hash[index >> 1] >> (index % 2 === 0 ? 4 : 0) & 15;
    out += nibble >= 8 ? lower[index].toUpperCase() : lower[index];
  }
  return out;
}
function pathBoundKeyPath(shareId) {
  if (typeof shareId !== "string" || !SHARE_ID.test(shareId)) {
    throw new AddressedContentSourceError("share-id-invalid", "addressed share id is invalid: 16 to 64 characters from lowercase letters, digits, '_' and '-', starting with a letter or digit (a lowercase UUID, hyphens included, is valid)");
  }
  return `share/${shareId}`;
}
function assertEncryptionNetwork(network) {
  const match = typeof network === "string" ? NETWORK.exec(network) : null;
  if (match === null) {
    throw new AddressedContentSourceError("network-invalid", "encryption network must be the owner's default network: urn:tinycloud:encryption:<did>:default");
  }
  const owner = match[1];
  const pkh = OWNER_PKH.exec(owner);
  if (pkh !== null) {
    if (pkh[2] !== checksumAddress(pkh[2])) {
      throw new AddressedContentSourceError("network-not-checksummed", "encryption network address must be EIP-55 checksummed; use defaultEncryptionNetworkForOwner(ownerDid)");
    }
  } else if (!OWNER_KEY.test(owner)) {
    throw new AddressedContentSourceError("network-invalid", "encryption network owner must be a did:pkh:eip155 address or a did:key");
  }
  return network;
}
var assertNetwork = assertEncryptionNetwork;
function decodeWrappedKey(encryptedSymmetricKey) {
  if (typeof encryptedSymmetricKey !== "string" || !BASE64.test(encryptedSymmetricKey)) {
    throw new AddressedContentSourceError("envelope-invalid", "wrapped content key is not strict base64");
  }
  try {
    return fromBase64Url3(encryptedSymmetricKey.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_"));
  } catch {
    throw new AddressedContentSourceError("envelope-invalid", "wrapped content key is not strict base64");
  }
}
function decodeBase64(value) {
  try {
    return fromBase64Url3(value.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_"));
  } catch {
    throw new AddressedContentSourceError("envelope-invalid", "envelope field is not strict base64");
  }
}
function wrappedKeyDigestHex(encryptedSymmetricKey) {
  return hex2(sha2562(decodeWrappedKey(encryptedSymmetricKey)));
}
function canonicalKeyHashHex(encryptedSymmetricKey) {
  return hex2(sha2562(textEncoder.encode(canonicalize2(encryptedSymmetricKey))));
}
function pathBoundSessionPermissions(input) {
  const encryptionNetwork = assertNetwork(input.encryptionNetwork);
  return [{ service: "tinycloud.encryption", path: `${encryptionNetwork}/share/`, actions: ["tinycloud.encryption/decrypt"] }];
}
function planPathBoundShare(input) {
  const keyPath = pathBoundKeyPath(input.shareId);
  const encryptionNetwork = assertNetwork(input.encryptionNetwork);
  const keyResource = `${encryptionNetwork}/${keyPath}`;
  return {
    shareId: input.shareId,
    encryptionNetwork,
    keyPath,
    keyResource,
    registrationPermissions: pathBoundSessionPermissions({ encryptionNetwork }),
    encryptOptions: (extra) => ({ networkId: encryptionNetwork, ...extra?.metadata === void 0 ? {} : { metadata: { ...extra.metadata } } })
  };
}
function pathBoundStoredBytes(envelope) {
  return textEncoder.encode(canonicalize2(envelope));
}
function assertEnvelope(plan, envelope) {
  if (envelope === null || typeof envelope !== "object" || envelope.v !== 2) {
    throw new AddressedContentSourceError("envelope-invalid", "path-bound content must be a v2 named-key envelope (encrypt with keys.encrypt, not encryptToNetwork)");
  }
  if (envelope.networkId !== plan.encryptionNetwork || envelope.keyPath !== plan.keyPath) {
    throw new AddressedContentSourceError("key-path-mismatch", "envelope network or key path does not match the share's plan");
  }
  if (!Number.isSafeInteger(envelope.keyVersion) || envelope.keyVersion < 1) {
    throw new AddressedContentSourceError("envelope-invalid", "envelope key version is invalid");
  }
  wrappedKeyDigestHex(envelope.encryptedSymmetricKey);
  if (envelope.encryptedSymmetricKeyHash !== canonicalKeyHashHex(envelope.encryptedSymmetricKey)) {
    throw new AddressedContentSourceError("envelope-invalid", "envelope key hash does not match its wrapped key");
  }
  const record = envelope;
  if (Object.keys(record).some((key) => !ENVELOPE_FIELDS.includes(key)) || !ENVELOPE_ALGS.includes(record.alg)) {
    throw new AddressedContentSourceError("envelope-invalid", "envelope has a field or algorithm the recipient does not accept");
  }
  if (typeof record.ciphertext !== "string" || !BASE64.test(record.ciphertext) || decodeBase64(record.ciphertext).length < 28) {
    throw new AddressedContentSourceError("envelope-invalid", "envelope ciphertext is not strict base64 of at least 28 bytes");
  }
  if (record.aad !== void 0 && (typeof record.aad !== "string" || !BASE64.test(record.aad))) {
    throw new AddressedContentSourceError("envelope-invalid", "envelope aad is not strict base64");
  }
  if (record.metadata !== void 0 && (record.metadata === null || typeof record.metadata !== "object" || Array.isArray(record.metadata) || Object.values(record.metadata).some((entry) => typeof entry !== "string"))) {
    throw new AddressedContentSourceError("envelope-invalid", "envelope metadata must be an object of strings");
  }
}
function bindPathBoundContentSource(input) {
  const { plan, envelope } = input;
  assertEnvelope(plan, envelope);
  const expected = pathBoundStoredBytes(envelope);
  if (input.storedBytes.length !== expected.length || input.storedBytes.some((byte, index) => byte !== expected[index])) {
    throw new AddressedContentSourceError("stored-bytes-mismatch", "uploaded bytes are not the canonical v2 envelope; upload pathBoundStoredBytes(envelope)");
  }
  return {
    shareId: plan.shareId,
    kvResource: input.kvResource,
    selector: input.selector,
    encryptionNetwork: plan.encryptionNetwork,
    encryptionKeyPath: plan.keyPath,
    encryptedSymmetricKeyDigestHex: wrappedKeyDigestHex(envelope.encryptedSymmetricKey),
    keyVersion: envelope.keyVersion,
    mode: "immutable",
    initialCiphertextDigestHex: hex2(sha2562(expected))
  };
}
async function encryptAddressedShareContent(input) {
  const { plan, keys } = input;
  const byteLength = input.plaintext.byteLength;
  const envelope = await keys.encrypt(plan.keyPath, input.plaintext, plan.encryptOptions(input.metadata === void 0 ? void 0 : { metadata: input.metadata }));
  assertEnvelope(plan, envelope);
  const storedBytes = pathBoundStoredBytes(envelope);
  return { envelope, storedBytes, byteLength };
}
function assertPathBoundContentSource(source, shareId) {
  if (source === void 0 || source === null || typeof source !== "object") {
    throw new AddressedContentSourceError("key-path-required", "addressed content source is missing");
  }
  if (source.encryptionKeyPath === void 0) {
    throw new AddressedContentSourceError("key-path-required", "addressed content source must name its key (encryptionKeyPath: share/<shareId>); a network-wide source is not accepted");
  }
  if (source.encryptionKeyPath !== pathBoundKeyPath(shareId)) {
    throw new AddressedContentSourceError("key-path-mismatch", "addressed content source key path must be share/<shareId> of this share");
  }
  if (typeof source.encryptedSymmetricKeyDigestHex !== "string" || !HEX_DIGEST.test(source.encryptedSymmetricKeyDigestHex)) {
    throw new AddressedContentSourceError("digest-invalid", "addressed content source needs encryptedSymmetricKeyDigestHex: 64 lowercase hex characters");
  }
  assertEncryptionNetwork(source.encryptionNetwork);
}
function authorizationMethodForTarget(target) {
  if (target.kind === "recipientDid") return "openkey-device";
  if (target.kind === "email") return "email-claim";
  if (target.kind === "emailDomain") return "email-claim";
  return void 0;
}
var empty22 = new Uint8Array(0);
function equals32(aa, bb) {
  if (aa === bb) {
    return true;
  }
  if (aa.byteLength !== bb.byteLength) {
    return false;
  }
  for (let ii = 0; ii < aa.byteLength; ii++) {
    if (aa[ii] !== bb[ii]) {
      return false;
    }
  }
  return true;
}
function coerce32(o) {
  if (o instanceof Uint8Array && o.constructor.name === "Uint8Array") {
    return o;
  }
  if (o instanceof ArrayBuffer) {
    return new Uint8Array(o);
  }
  if (ArrayBuffer.isView(o)) {
    return new Uint8Array(o.buffer, o.byteOffset, o.byteLength);
  }
  throw new Error("Unknown type, must be binary type");
}
function base22(ALPHABET, name) {
  if (ALPHABET.length >= 255) {
    throw new TypeError("Alphabet too long");
  }
  var BASE_MAP = new Uint8Array(256);
  for (var j = 0; j < BASE_MAP.length; j++) {
    BASE_MAP[j] = 255;
  }
  for (var i = 0; i < ALPHABET.length; i++) {
    var x = ALPHABET.charAt(i);
    var xc = x.charCodeAt(0);
    if (BASE_MAP[xc] !== 255) {
      throw new TypeError(x + " is ambiguous");
    }
    BASE_MAP[xc] = i;
  }
  var BASE = ALPHABET.length;
  var LEADER = ALPHABET.charAt(0);
  var FACTOR = Math.log(BASE) / Math.log(256);
  var iFACTOR = Math.log(256) / Math.log(BASE);
  function encode5(source) {
    if (source instanceof Uint8Array)
      ;
    else if (ArrayBuffer.isView(source)) {
      source = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    } else if (Array.isArray(source)) {
      source = Uint8Array.from(source);
    }
    if (!(source instanceof Uint8Array)) {
      throw new TypeError("Expected Uint8Array");
    }
    if (source.length === 0) {
      return "";
    }
    var zeroes = 0;
    var length32 = 0;
    var pbegin = 0;
    var pend = source.length;
    while (pbegin !== pend && source[pbegin] === 0) {
      pbegin++;
      zeroes++;
    }
    var size = (pend - pbegin) * iFACTOR + 1 >>> 0;
    var b58 = new Uint8Array(size);
    while (pbegin !== pend) {
      var carry = source[pbegin];
      var i2 = 0;
      for (var it1 = size - 1; (carry !== 0 || i2 < length32) && it1 !== -1; it1--, i2++) {
        carry += 256 * b58[it1] >>> 0;
        b58[it1] = carry % BASE >>> 0;
        carry = carry / BASE >>> 0;
      }
      if (carry !== 0) {
        throw new Error("Non-zero carry");
      }
      length32 = i2;
      pbegin++;
    }
    var it2 = size - length32;
    while (it2 !== size && b58[it2] === 0) {
      it2++;
    }
    var str = LEADER.repeat(zeroes);
    for (; it2 < size; ++it2) {
      str += ALPHABET.charAt(b58[it2]);
    }
    return str;
  }
  function decodeUnsafe(source) {
    if (typeof source !== "string") {
      throw new TypeError("Expected String");
    }
    if (source.length === 0) {
      return new Uint8Array();
    }
    var psz = 0;
    if (source[psz] === " ") {
      return;
    }
    var zeroes = 0;
    var length32 = 0;
    while (source[psz] === LEADER) {
      zeroes++;
      psz++;
    }
    var size = (source.length - psz) * FACTOR + 1 >>> 0;
    var b256 = new Uint8Array(size);
    while (source[psz]) {
      var carry = BASE_MAP[source.charCodeAt(psz)];
      if (carry === 255) {
        return;
      }
      var i2 = 0;
      for (var it3 = size - 1; (carry !== 0 || i2 < length32) && it3 !== -1; it3--, i2++) {
        carry += BASE * b256[it3] >>> 0;
        b256[it3] = carry % 256 >>> 0;
        carry = carry / 256 >>> 0;
      }
      if (carry !== 0) {
        throw new Error("Non-zero carry");
      }
      length32 = i2;
      psz++;
    }
    if (source[psz] === " ") {
      return;
    }
    var it4 = size - length32;
    while (it4 !== size && b256[it4] === 0) {
      it4++;
    }
    var vch = new Uint8Array(zeroes + (size - it4));
    var j2 = zeroes;
    while (it4 !== size) {
      vch[j2++] = b256[it4++];
    }
    return vch;
  }
  function decode9(string) {
    var buffer = decodeUnsafe(string);
    if (buffer) {
      return buffer;
    }
    throw new Error(`Non-${name} character`);
  }
  return {
    encode: encode5,
    decodeUnsafe,
    decode: decode9
  };
}
var src22 = base22;
var _brrp__multiformats_scope_baseX22 = src22;
var base_x_default22 = _brrp__multiformats_scope_baseX22;
var Encoder22 = class {
  name;
  prefix;
  baseEncode;
  constructor(name, prefix, baseEncode) {
    this.name = name;
    this.prefix = prefix;
    this.baseEncode = baseEncode;
  }
  encode(bytes3) {
    if (bytes3 instanceof Uint8Array) {
      return `${this.prefix}${this.baseEncode(bytes3)}`;
    } else {
      throw Error("Unknown type, must be binary type");
    }
  }
};
var Decoder22 = class {
  name;
  prefix;
  baseDecode;
  prefixCodePoint;
  constructor(name, prefix, baseDecode) {
    this.name = name;
    this.prefix = prefix;
    const prefixCodePoint = prefix.codePointAt(0);
    if (prefixCodePoint === void 0) {
      throw new Error("Invalid prefix character");
    }
    this.prefixCodePoint = prefixCodePoint;
    this.baseDecode = baseDecode;
  }
  decode(text) {
    if (typeof text === "string") {
      if (text.codePointAt(0) !== this.prefixCodePoint) {
        throw Error(`Unable to decode multibase string ${JSON.stringify(text)}, ${this.name} decoder only supports inputs prefixed with ${this.prefix}`);
      }
      return this.baseDecode(text.slice(this.prefix.length));
    } else {
      throw Error("Can only multibase decode strings");
    }
  }
  or(decoder) {
    return or22(this, decoder);
  }
};
var ComposedDecoder22 = class {
  decoders;
  constructor(decoders) {
    this.decoders = decoders;
  }
  or(decoder) {
    return or22(this, decoder);
  }
  decode(input) {
    const prefix = input[0];
    const decoder = this.decoders[prefix];
    if (decoder != null) {
      return decoder.decode(input);
    } else {
      throw RangeError(`Unable to decode multibase string ${JSON.stringify(input)}, only inputs prefixed with ${Object.keys(this.decoders)} are supported`);
    }
  }
};
function or22(left, right) {
  return new ComposedDecoder22({
    ...left.decoders ?? { [left.prefix]: left },
    ...right.decoders ?? { [right.prefix]: right }
  });
}
var Codec22 = class {
  name;
  prefix;
  baseEncode;
  baseDecode;
  encoder;
  decoder;
  constructor(name, prefix, baseEncode, baseDecode) {
    this.name = name;
    this.prefix = prefix;
    this.baseEncode = baseEncode;
    this.baseDecode = baseDecode;
    this.encoder = new Encoder22(name, prefix, baseEncode);
    this.decoder = new Decoder22(name, prefix, baseDecode);
  }
  encode(input) {
    return this.encoder.encode(input);
  }
  decode(input) {
    return this.decoder.decode(input);
  }
};
function from22({ name, prefix, encode: encode5, decode: decode9 }) {
  return new Codec22(name, prefix, encode5, decode9);
}
function baseX22({ name, prefix, alphabet }) {
  const { encode: encode5, decode: decode9 } = base_x_default22(alphabet, name);
  return from22({
    prefix,
    name,
    encode: encode5,
    decode: (text) => coerce32(decode9(text))
  });
}
function decode52(string, alphabetIdx, bitsPerChar, name) {
  let end = string.length;
  while (string[end - 1] === "=") {
    --end;
  }
  const out = new Uint8Array(end * bitsPerChar / 8 | 0);
  let bits = 0;
  let buffer = 0;
  let written = 0;
  for (let i = 0; i < end; ++i) {
    const value = alphabetIdx[string[i]];
    if (value === void 0) {
      throw new SyntaxError(`Non-${name} character`);
    }
    buffer = buffer << bitsPerChar | value;
    bits += bitsPerChar;
    if (bits >= 8) {
      bits -= 8;
      out[written++] = 255 & buffer >> bits;
    }
  }
  if (bits >= bitsPerChar || (255 & buffer << 8 - bits) !== 0) {
    throw new SyntaxError("Unexpected end of data");
  }
  return out;
}
function encode32(data, alphabet, bitsPerChar) {
  const pad = alphabet[alphabet.length - 1] === "=";
  const mask = (1 << bitsPerChar) - 1;
  let out = "";
  let bits = 0;
  let buffer = 0;
  for (let i = 0; i < data.length; ++i) {
    buffer = buffer << 8 | data[i];
    bits += 8;
    while (bits > bitsPerChar) {
      bits -= bitsPerChar;
      out += alphabet[mask & buffer >> bits];
    }
  }
  if (bits !== 0) {
    out += alphabet[mask & buffer << bitsPerChar - bits];
  }
  if (pad) {
    while ((out.length * bitsPerChar & 7) !== 0) {
      out += "=";
    }
  }
  return out;
}
function createAlphabetIdx22(alphabet) {
  const alphabetIdx = {};
  for (let i = 0; i < alphabet.length; ++i) {
    alphabetIdx[alphabet[i]] = i;
  }
  return alphabetIdx;
}
function rfc464822({ name, prefix, bitsPerChar, alphabet }) {
  const alphabetIdx = createAlphabetIdx22(alphabet);
  return from22({
    prefix,
    name,
    encode(input) {
      return encode32(input, alphabet, bitsPerChar);
    },
    decode(input) {
      return decode52(input, alphabetIdx, bitsPerChar, name);
    }
  });
}
var base58btc22 = baseX22({
  name: "base58btc",
  prefix: "z",
  alphabet: "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
});
var base58flickr22 = baseX22({
  name: "base58flickr",
  prefix: "Z",
  alphabet: "123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ"
});
var TERMINAL_DELEGATION_FACT = Object.freeze({
  "xyz.tinycloud.policy/delegationMode": "terminal"
});
function isTerminalDelegation(authorization) {
  const parts = authorization.replace(/^Bearer\s+/i, "").split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0))));
    const facts = typeof payload === "object" && payload !== null ? payload.fct : void 0;
    return Array.isArray(facts) && facts.some((fact) => typeof fact === "object" && fact !== null && fact["xyz.tinycloud.policy/delegationMode"] === "terminal");
  } catch {
    return false;
  }
}
var NATIVE_SHARE_FRAGMENT_PARAMETER = "tc1";
function canonicalViewerUrl(viewerOrigin) {
  const url = new URL(viewerOrigin);
  if (url.protocol !== "https:" || url.origin !== viewerOrigin || url.pathname !== "/" || url.search || url.hash) throw new TypeError("viewer origin must be a canonical HTTPS origin");
  url.pathname = "/viewer";
  return url;
}
async function createNativeShare(sharing, input) {
  if (!input.path || input.path.startsWith("/") || input.path.endsWith("/") || input.path.includes("..") || input.path.includes("//")) throw new TypeError("native share path must be one canonical TinyCloud KV key");
  const generated = await sharing.generate({ path: input.path, actions: ["tinycloud.kv/get"], expiry: input.expiresAt, allowSubDelegation: false, ...input.includePlacement === void 0 ? {} : { includePlacement: input.includePlacement } });
  if (generated.ok !== true) {
    const error = new Error(typeof generated.error?.message === "string" ? generated.error.message : "TinyCloud sharing service rejected delegation generation");
    if (typeof generated.error?.code === "string") Object.assign(error, { code: generated.error.code });
    throw error;
  }
  if (typeof generated.data?.token !== "string" || typeof generated.data.delegation?.cid !== "string" || !(generated.data.expiresAt instanceof Date)) throw new Error("TinyCloud sharing service returned incomplete delegation metadata");
  if (typeof generated.data.delegation.authHeader !== "string" || !isTerminalDelegation(generated.data.delegation.authHeader)) throw new Error("TinyCloud sharing service returned a link delegation that could be delegated onward");
  const delegation = sharing.decodeLink(generated.data.token);
  if (typeof delegation.spaceId !== "string" || delegation.spaceId.length === 0 || typeof delegation.path !== "string" || delegation.path.length === 0) throw new Error("TinyCloud sharing service returned a non-canonical delegation authority");
  const url = canonicalViewerUrl(input.viewerOrigin);
  url.hash = `${NATIVE_SHARE_FRAGMENT_PARAMETER}=${encodeURIComponent(generated.data.token)}`;
  return { url: url.toString(), delegationCid: generated.data.delegation.cid, expiresAt: generated.data.expiresAt, spaceId: delegation.spaceId };
}
function parseNativeShareUrl(value) {
  const url = new URL(value);
  if (url.search || url.pathname !== "/viewer") throw new TypeError("native shares must carry tc1 only in the /viewer URL fragment");
  const fragment = new URLSearchParams(url.hash.slice(1));
  const token = fragment.get(NATIVE_SHARE_FRAGMENT_PARAMETER);
  if (!token || fragment.size !== 1) throw new TypeError("missing native share fragment");
  return token;
}
var SHARE_RENEWAL_MAX_MS = 30 * 864e5;
var ShareRenewalError = class extends Error {
  constructor(code32, message) {
    super(message);
    this.code = code32;
    this.name = "ShareRenewalError";
  }
};
function shareRenewalWindow(input) {
  const { publishedAt, expiresAt, renewMs } = input;
  if (!Number.isSafeInteger(renewMs) || renewMs <= 0) throw new ShareRenewalError("invalid-request", "share renewal must be a positive duration");
  if (renewMs > SHARE_RENEWAL_MAX_MS) throw new ShareRenewalError("lifetime-exceeds-cap", `share renewal can be at most ${SHARE_RENEWAL_MAX_MS / 864e5} days`);
  const renewUntil = publishedAt.getTime() + renewMs;
  if (!Number.isFinite(renewUntil) || !(renewUntil > expiresAt.getTime())) {
    throw new ShareRenewalError("invalid-request", "share renewal must be longer than the share's lifetime: it counts from publication, so a shorter one adds no time");
  }
  return { renewUntil: new Date(renewUntil).toISOString() };
}
function isBearer(record) {
  return (record.targetKind ?? (record.recipientMatcher.kind === "bearer" ? "bearer" : "addressed")) === "bearer";
}
function planShareRenewal(record, input) {
  if (!isBearer(record)) throw new ShareRenewalError("not-renewable", "only link shares renew; publish an addressed share again");
  if (record.renewal === void 0) throw new ShareRenewalError("not-renewable", "this share was published without renewal; publish it again");
  if (record.revokedAt !== void 0) throw new ShareRenewalError("revoked", "this share was revoked");
  const now = input.now.getTime();
  const renewUntil = Date.parse(record.renewal.renewUntil);
  if (!Number.isFinite(renewUntil)) throw new ShareRenewalError("invalid-request", "share renewal window is invalid");
  if (renewUntil <= now) throw new ShareRenewalError("renewal-ended", "this share's renewal window has ended; publish it again");
  let end;
  if (input.expiresAt !== void 0) {
    end = input.expiresAt.getTime();
    if (!Number.isFinite(end) || end <= now) throw new ShareRenewalError("invalid-request", "a renewed link must end in the future");
    if (end > renewUntil) throw new ShareRenewalError("lifetime-exceeds-cap", `a renewed link can end no later than ${record.renewal.renewUntil}`);
  } else {
    const lifetime = Date.parse(record.expiresAt) - Date.parse(record.registeredAt);
    end = Math.min(now + (Number.isFinite(lifetime) && lifetime > 0 ? lifetime : SHARE_RENEWAL_MAX_MS), renewUntil);
  }
  if (end - now > SHARE_RENEWAL_MAX_MS) throw new ShareRenewalError("lifetime-exceeds-cap", `a renewed link can last at most ${SHARE_RENEWAL_MAX_MS / 864e5} days`);
  return new Date(end);
}
async function renewNativeShare(sharing, record, input) {
  const now = input.now ?? /* @__PURE__ */ new Date();
  const expiresAt = planShareRenewal(record, { now, ...input.expiresAt === void 0 ? {} : { expiresAt: input.expiresAt } });
  if (record.resource.kind !== "exact") throw new ShareRenewalError("not-renewable", "only a single-file link share renews");
  const share = await createNativeShare(sharing, { path: record.resource.path, expiresAt, viewerOrigin: input.viewerOrigin });
  if (share.spaceId !== record.target.spaceId) throw new Error("renewed link authority does not match the shared space");
  const { revokedAt: _revoked, deliveredRecipients: _delivered, proofs: _proofs, provenance: _provenance, ...kept } = record;
  return {
    share,
    record: {
      ...kept,
      shareId: share.delegationCid,
      enforcementDelegationCid: share.delegationCid,
      link: share.url,
      registeredAt: now.toISOString(),
      expiresAt: share.expiresAt.toISOString(),
      renewedFrom: record.shareId
    }
  };
}
function validRecipientDid(value) {
  if (value.length === 0 || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return false;
  const parts = value.split(":");
  if (parts.length < 3 || parts[0] !== "did" || !/^[a-z0-9]+$/.test(parts[1] ?? "")) return false;
  const identifier = parts.slice(2);
  if (identifier.some((part) => part.length === 0)) return false;
  if (parts[1] === "web") {
    const host = identifier[0] ?? "";
    if (host.length > 253 || host.split(".").some((label) => !label || label.length > 63 || !/^[A-Za-z0-9-]+$/.test(label) || label.startsWith("-") || label.endsWith("-"))) return false;
    return identifier.slice(1).every((part) => /^[A-Za-z0-9._%-]+$/.test(part));
  }
  if (parts[1] === "pkh") return identifier.length >= 3 && identifier.every((part) => /^[A-Za-z0-9._%-]+$/.test(part));
  if (parts[1] === "key") {
    try {
      const bytes3 = base58btc22.decode(identifier.join(":"));
      return bytes3.length === 34 && bytes3[0] === 237 && bytes3[1] === 1;
    } catch {
      return false;
    }
  }
  return false;
}
function normalizeShareTarget(target) {
  if (target.kind === "bearer") return target;
  if (target.kind === "recipientDid") {
    if (!validRecipientDid(target.did)) throw new TypeError("recipient DID is invalid");
    return { kind: target.kind, did: target.did };
  }
  if (target.kind === "email") {
    const mailbox = canonicalMailbox2(target.address);
    if (mailbox === void 0) throw new TypeError("recipient email is invalid");
    return { kind: target.kind, address: mailbox.email };
  }
  const domain = target.domain.toLowerCase();
  if (!isCanonicalEmailDomain2(domain)) throw new TypeError("recipient email domain is invalid");
  return { kind: target.kind, domain };
}
function targetAuthorizationMethod(target) {
  return authorizationMethodForTarget(target);
}
function publishFilename(value) {
  try {
    return canonicalShareFilename2(value);
  } catch {
    throw new SharePublishError("invalid-argument", hasUnsafeFilenameCodePoint2(value) ? "filename contains control or invisible characters" : "filename must be one safe path segment");
  }
}
async function publishTargetShare(input) {
  const target = normalizeShareTarget(input.target);
  const filename = publishFilename(input.filename);
  const files = input.files?.map((file) => ({ ...file, filename: publishFilename(file.filename) }));
  if (input.targetAdapter === void 0) {
    if (target.kind === "bearer") throw new SharePublishError("authority-required", "native bearer publication requires an authenticated TinyCloud node");
    return {
      state: "authorization-required",
      method: targetAuthorizationMethod(target)
    };
  }
  const source = input.source instanceof Uint8Array ? input.source.slice() : await (async () => {
    const chunks = [];
    let size = 0;
    for await (const chunk of input.source) {
      if (!(chunk instanceof Uint8Array)) throw new TypeError("share publication source yielded invalid bytes");
      size += chunk.byteLength;
      if (size > (input.maxBytes ?? SHARE_CONTENT_LIMIT)) throw new SharePublishError("max-bytes-exceeded", "share publication exceeds maxBytes");
      chunks.push(chunk.slice());
    }
    const bytes3 = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes3.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes3;
  })();
  if (source.byteLength === 0) throw new SharePublishError("invalid-argument", "share content is empty");
  if (target.kind === "bearer" && input.allowBinary !== true) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(source);
    } catch {
      throw new SharePublishError("invalid-argument", "Markdown input must be valid UTF-8");
    }
  }
  const publishFiles = files === void 0 || files.length === 0 ? [{ bytes: source }] : files;
  const limit = input.maxBytes ?? SHARE_CONTENT_LIMIT;
  let totalBytes = 0;
  for (const file of publishFiles) {
    totalBytes += file.bytes.byteLength;
    if (!Number.isSafeInteger(totalBytes) || totalBytes > limit) {
      throw new SharePublishError("max-bytes-exceeded", "share publication exceeds the combined byte limit");
    }
  }
  const nowMs = input.now?.() ?? Date.now();
  const expiresAt = input.expiresAt ?? new Date(nowMs + DEFAULT_SHARE_LIFETIME_MS);
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= nowMs) throw new SharePublishError("invalid-argument", "expiresAt must be a valid future time");
  let renewal;
  if (input.renewMs !== void 0) {
    if (target.kind !== "bearer") throw new SharePublishError("invalid-argument", "only link shares can renew");
    try {
      renewal = shareRenewalWindow({ publishedAt: new Date(nowMs), expiresAt, renewMs: input.renewMs });
    } catch (error) {
      throw new SharePublishError("invalid-argument", error instanceof Error ? error.message : "share renewal is invalid");
    }
  }
  const published = await input.targetAdapter.publish({
    source,
    filename,
    ...files === void 0 ? {} : { files },
    ...input.mediaType === void 0 ? {} : { mediaType: input.mediaType },
    ...input.resourceKind === void 0 ? {} : { resourceKind: input.resourceKind },
    ...input.actions === void 0 ? {} : { actions: input.actions },
    target,
    expiresAt,
    expiryWasExplicit: input.expiryWasExplicit ?? input.expiresAt !== void 0,
    ...input.expiresInMs === void 0 ? {} : { expiresInMs: input.expiresInMs },
    origin: input.origin,
    ...input.notify === void 0 ? {} : { notify: input.notify },
    ...input.credentialDescriptor === void 0 ? {} : { credentialDescriptor: input.credentialDescriptor },
    ...input.issuerDid === void 0 ? {} : { issuerDid: input.issuerDid },
    ...input.issuerKid === void 0 ? {} : { issuerKid: input.issuerKid }
  });
  if (renewal === void 0 || "state" in published) return published;
  return withMetadata(published, { ...published.metadata, renewal });
}
function withMetadata(published, metadata) {
  const { toJSON, ...descriptors } = Object.getOwnPropertyDescriptors(published);
  const copy = Object.create(Object.getPrototypeOf(published), { ...descriptors, metadata: { value: metadata, enumerable: true } });
  if (toJSON !== void 0) Object.defineProperty(copy, "toJSON", { enumerable: false, value: () => redactPublishedShare(copy) });
  return copy;
}
var POLICY_V1_DOMAIN = "xyz.tinycloud.policy/policy/v1\0";
var POLICY_V2_DOMAIN = "xyz.tinycloud.policy/policy/v2\0";
var POLICY_CAPABILITY_V1_DOMAIN2 = "xyz.tinycloud.policy/PolicyCapability/v1\0";
var CONTENT_SOURCE_V1_DOMAIN2 = "xyz.tinycloud.policy/ContentSource/v1\0";
var NATIVE_PROJECTION_V1_DOMAIN2 = "xyz.tinycloud.policy/NativeProjection/v1\0";
var ENVELOPE_V3_DOMAIN = "xyz.tinycloud.share/envelope/v3\0";
var textEncoder2 = new TextEncoder();
function targetMatcher(target) {
  if (target.kind === "recipientDid") return { kind: "recipientDid", value: target.did };
  if (target.kind === "email") return { kind: "exactEmail", value: target.address };
  return { kind: "emailDomain", value: target.domain };
}
function targetKind(target) {
  return target.kind;
}
var OWNER_SHARE_ACTIONS = /* @__PURE__ */ new Set(["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/metadata", "tinycloud.kv/put"]);
function assertSafeInput(input) {
  pathBoundKeyPath(input.shareId);
  assertPathBoundContentSource(input.contentSource, input.shareId);
  if (!Number.isSafeInteger(input.byteLength) || input.byteLength < 0 || input.byteLength > SHARE_CONTENT_LIMIT) throw new TypeError("addressed content length is invalid");
  if (!Number.isFinite(input.expiresAt.getTime()) || input.expiresAt.getTime() <= Date.now()) throw new TypeError("addressed share expiry must be in the future");
  if (input.artifact === "html" && (input.resource.kind !== "prefix" || !input.actions.includes("read") || !input.actions.includes("list"))) throw new TypeError("html artifacts require a readable prefix");
  if (input.contentSource.shareId !== input.shareId || input.contentSource.selector !== input.resource.kind) throw new TypeError("addressed content source is not bound to the share");
}
function hex3(bytes3) {
  return [...bytes3].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function digestHex(value, domain) {
  return hex3(sha2562(textEncoder2.encode(`${domain}${canonicalize2(value)}`)));
}
function sortCanonical(values) {
  return [...values].sort((left, right) => canonicalize2(left).localeCompare(canonicalize2(right)));
}
function base32Lower2(bytes3) {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  let output = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes3) {
    buffer = buffer << 8 | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[buffer >>> bits - 5 & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[buffer << 5 - bits & 31];
  return output;
}
function rfc3339Seconds(value) {
  return new Date(Math.floor(value.getTime() / 1e3) * 1e3).toISOString().replace(".000Z", "Z");
}
function nativeProjection(capabilities) {
  return sortCanonical(capabilities.map((capability) => capability.kind === "encryption" ? { service: "tinycloud.encryption", space: capability.resource, path: capability.resource, actions: [capability.action] } : {
    service: "tinycloud.kv",
    space: capability.resource.slice(0, capability.resource.indexOf("/kv/")),
    path: capability.resource.slice(capability.resource.indexOf("/kv/") + 4),
    actions: [...capability.actions],
    caveat: { type: "xyz.tinycloud.resource/selector", kind: capability.selector, value: capability.resource }
  }));
}
async function createPolicy(options, capabilities) {
  const fields = {
    ownerDid: options.authority.ownerDid,
    createdAt: rfc3339Seconds(/* @__PURE__ */ new Date()),
    expiresAt: rfc3339Seconds(options.expiresAt),
    contentSource: options.contentSource,
    capabilityCeiling: [...capabilities]
  };
  const unsigned = options.credentialRequirement === void 0 ? { schema: "xyz.tinycloud.policy/policy/v1", ...fields } : { schema: "xyz.tinycloud.policy/policy/v2", ...fields, credentialRequirement: options.credentialRequirement };
  const domain = options.credentialRequirement === void 0 ? POLICY_V1_DOMAIN : POLICY_V2_DOMAIN;
  const policyDigestHex = digestHex(unsigned, domain);
  const signature = await options.authority.sign(sha2562(textEncoder2.encode(`${domain}${canonicalize2(unsigned)}`)));
  if (signature.byteLength !== 64) throw new TypeError("policy signature must be Ed25519");
  const policy = {
    ...unsigned,
    policyId: `pol_${base32Lower2(Uint8Array.from(policyDigestHex.match(/../g), (byte) => Number.parseInt(byte, 16)))}`,
    signature: { suite: "Ed25519", signerDid: options.authority.ownerDid, value: toBase64Url(signature) }
  };
  return { policy, policyCid: await computeCid(textEncoder2.encode(canonicalize2(policy))), policyDigestHex };
}
function addressedPlan(options) {
  const capabilities = sortCanonical([
    { kind: "kv", resource: options.contentSource.kvResource, selector: options.resource.kind, actions: [...options.policyActions] },
    // Only this share's one key: there is no network-scope capability.
    { kind: "encryption", resource: `${options.contentSource.encryptionNetwork}/${options.contentSource.encryptionKeyPath}`, action: "tinycloud.encryption/decrypt" }
  ]);
  return {
    expiry: rfc3339Seconds(options.expiresAt),
    capabilities,
    contentSourceDigestHex: digestHex(options.contentSource, CONTENT_SOURCE_V1_DOMAIN2),
    capabilityCeilingHashHex: digestHex(capabilities, POLICY_CAPABILITY_V1_DOMAIN2),
    nativeProjectionHashHex: digestHex(nativeProjection(capabilities), NATIVE_PROJECTION_V1_DOMAIN2)
  };
}
function unsignedAddressedEnvelope(input) {
  const { options } = input;
  return {
    version: 3,
    shareId: options.shareId,
    recipientMatcher: input.matcher,
    ...options.deliveryEmail === void 0 ? {} : { deliveryEmail: options.deliveryEmail },
    actions: [...options.actions],
    resource: { ...options.resource },
    target: { origin: options.nodeOrigin, nodeAudience: input.attestedEnforcerBinding.enforcerDid, spaceId: options.spaceId },
    policy: input.policy,
    policyCid: input.policyCid,
    policyRoot: input.policyRoot,
    enforcementRoot: input.enforcementRoot,
    attestedEnforcerBinding: input.attestedEnforcerBinding,
    contentSource: options.contentSource,
    contentSourceDigestHex: input.contentSourceDigestHex,
    encryptionNetwork: options.contentSource.encryptionNetwork,
    expiry: input.expiry,
    display: { filename: options.filename },
    encrypted: true,
    metadata: {
      mediaType: options.mediaType,
      byteLength: options.byteLength,
      filename: options.filename,
      ...options.mediaType.startsWith("text/") ? { encoding: "utf-8" } : {},
      ...options.artifact === void 0 ? {} : { artifact: options.artifact }
    },
    ...options.artifactPin === void 0 ? {} : { artifactPin: options.artifactPin }
  };
}
function signedAddressedEnvelope(unsigned, signerDid, signature) {
  return { ...unsigned, signature: { signerDid, algorithm: "Ed25519", value: toBase64Url(signature) } };
}
function publicationResult(input) {
  const result = {
    protocol: "tinycloud-share",
    version: SHARE_PUBLISH_RESULT_VERSION,
    url: input.url,
    link: { kind: "policy", cid: input.envelopeCid },
    metadata: {
      protocol: "tinycloud-share",
      version: 1,
      shareId: input.options.shareId,
      origin: input.options.shareOrigin,
      target: { kind: targetKind(input.options.target), origin: input.options.nodeOrigin, nodeAudience: input.enforcerDid, spaceId: input.options.spaceId },
      resource: { ...input.options.resource },
      actions: [...input.options.actions],
      expiresAt: input.expiry,
      display: { filename: input.options.filename },
      recipientMatcher: { ...input.matcher },
      policyCid: input.policyCid,
      ownerDelegationCid: input.policyRootCid,
      enforcementDelegationCid: input.enforcementRootCid,
      ownerDid: input.options.authority.ownerDid,
      enforcerDid: input.enforcerDid,
      envelopeCid: input.envelopeCid,
      shareCid: input.envelopeCid
    }
  };
  Object.defineProperty(result, "toJSON", { enumerable: false, value: () => redactPublishedShare(result) });
  Object.defineProperty(result, "url", { enumerable: false, value: input.url });
  Object.defineProperty(result, "deliveryMaterial", { enumerable: false, value: input.deliveryMaterial });
  return result;
}
var EMAIL_PROFILE = { id: "tinycloud.email-proof/v1", version: 1 };
var EMAIL_DOMAIN_PROFILE = { id: "tinycloud.email-domain-proof/v1", version: 1 };
var EMAIL_CREDENTIAL_TYPE = { id: "opencredentials.email/v1", version: 1 };
var EMAIL_DESCRIPTOR_DIGEST = "1tg-qphmKBVtNwzVg9xyz-xxqt_xtMXAsQyXw46m8S0";
var EMAIL_DOMAIN_DESCRIPTOR_DIGEST = "33X5mAkZZgApdD3xh_T-3KS5moop0J2Nloi2nqWsdWY";
var EMAIL_CREDENTIAL_ISSUER_DID = "did:web:issuer.credentials.org";
var EMAIL_CREDENTIAL_ISSUER_KID = `${EMAIL_CREDENTIAL_ISSUER_DID}#controller`;
function mailboxCredentialCommitment(target) {
  const profile = target.kind === "email" ? EMAIL_PROFILE : EMAIL_DOMAIN_PROFILE;
  const requirement = target.kind === "email" ? { type: "TinyCloudCredentialRequirement", version: 1, profile, credentialType: EMAIL_CREDENTIAL_TYPE, claims: { email: target.address }, maxAgeSeconds: 3600 } : { type: "TinyCloudCredentialRequirement", version: 1, profile, credentialType: EMAIL_CREDENTIAL_TYPE, claims: { emailDomain: target.domain }, maxAgeSeconds: 300 };
  return {
    type: "TinyCloudPolicyCredentialRequirement",
    version: 1,
    requirementDigest: toBase64Url(sha2562(textEncoder2.encode(canonicalize2(requirement)))),
    descriptorDigest: target.kind === "email" ? EMAIL_DESCRIPTOR_DIGEST : EMAIL_DOMAIN_DESCRIPTOR_DIGEST,
    issuerDid: EMAIL_CREDENTIAL_ISSUER_DID,
    issuerKid: EMAIL_CREDENTIAL_ISSUER_KID,
    profile,
    credentialType: EMAIL_CREDENTIAL_TYPE
  };
}
function prepareAddressedShare(request) {
  try {
    canonicalShareFilename2(request.filename);
  } catch {
    throw new TypeError("addressed filename is invalid");
  }
  if (request.actions.length === 0 || request.policyActions.length === 0) throw new TypeError("addressed share actions are empty");
  if (request.policyActions.some((action) => !OWNER_SHARE_ACTIONS.has(action))) throw new TypeError("addressed share action is not supported");
  if (request.deliveryEmail !== void 0 && !isEnvelopeDeliveryEmail2(request.deliveryEmail)) throw new TypeError("delivery email is not a valid envelope address");
  const target = normalizeShareTarget(request.target);
  if (target.kind === "bearer") throw new TypeError("addressed target is required");
  if (target.kind === "recipientDid") return { target };
  if (target.kind === "emailDomain" && request.deliveryEmail !== void 0 && (request.deliveryEmail !== request.deliveryEmail.toLowerCase() || !request.deliveryEmail.endsWith(`@${target.domain}`))) {
    throw new TypeError("email-domain delivery address must be a lowercase mailbox at the domain");
  }
  return { target, credentialRequirement: mailboxCredentialCommitment(target) };
}
function assertMailboxCommitment(commitment, target) {
  const label = target.kind === "email" ? "email" : "email-domain";
  if (commitment === void 0) throw new TypeError(`${label} shares require a credential requirement`);
  const expected = mailboxCredentialCommitment(target);
  if (canonicalize2(commitment.profile) !== canonicalize2(expected.profile) || canonicalize2(commitment.credentialType) !== canonicalize2(expected.credentialType) || commitment.descriptorDigest !== expected.descriptorDigest || commitment.issuerDid !== expected.issuerDid || commitment.issuerKid !== expected.issuerKid) throw new TypeError(`${label} shares require the ${label} credential profile`);
  if (commitment.requirementDigest !== expected.requirementDigest) throw new TypeError(`credential requirement is not bound to the email ${target.kind === "email" ? "address" : "domain"}`);
}
async function publishAddressedShare(input) {
  assertSafeInput(input);
  const { target } = prepareAddressedShare(input);
  assertArtifactBinding({
    ...input.artifactPin === void 0 ? {} : { artifactPin: input.artifactPin },
    target: { spaceId: input.spaceId },
    contentSource: input.contentSource,
    resource: input.resource,
    actions: input.actions,
    policyKvActions: input.policyActions
  });
  const options = { ...input, filename: canonicalShareFilename2(input.filename) };
  if (target.kind !== "recipientDid") assertMailboxCommitment(options.credentialRequirement, target);
  const matcher = targetMatcher(target);
  const { expiry, capabilities, contentSourceDigestHex, capabilityCeilingHashHex, nativeProjectionHashHex } = addressedPlan(options);
  await assertSealedBodyFits({ ...options, matcher, ownerDid: options.authority.ownerDid });
  const created = await createPolicy(options, capabilities);
  const commonRoot = {
    ownerDid: options.authority.ownerDid,
    policyId: created.policy.policyId,
    policyDigestHex: created.policyDigestHex,
    policyCid: created.policyCid,
    contentSourceDigestHex,
    capabilityCeilingHashHex,
    nativeProjectionHashHex,
    notBefore: new Date(created.policy.createdAt),
    expiresAt: new Date(expiry),
    nodeAudience: options.nodeAudience,
    capabilities
  };
  const policyRootReceipt = await options.authority.createOwnerRoot({ ...commonRoot, role: "policy-authority", audienceDid: `did:tinycloud:policy:${created.policyDigestHex}` });
  const enforcementRootReceipt = await options.authority.createOwnerRoot({ ...commonRoot, role: "policy-enforcement", audienceDid: options.enforcerDid });
  const policyRoot = { cid: policyRootReceipt.cid, authorization: policyRootReceipt.delegationHeader.Authorization.replace(/^Bearer\s+/i, ""), role: "policy-authority" };
  const enforcementRoot = { cid: enforcementRootReceipt.cid, authorization: enforcementRootReceipt.delegationHeader.Authorization.replace(/^Bearer\s+/i, ""), role: "policy-enforcement" };
  const registration = await options.authority.registerPolicy({
    policyCid: created.policyCid,
    policy: created.policy,
    policyRoot,
    enforcementRoot,
    contentSourceDigestHex,
    nativeProjectionHashHex,
    rootExpiresAt: expiry,
    enforcerDid: options.enforcerDid,
    expectedNodeAudience: options.nodeAudience
  });
  if (registration.policyCid !== created.policyCid || registration.policyRootCid !== policyRoot.cid || registration.enforcementRootCid !== enforcementRoot.cid) throw new Error("Policy/v3 registration receipt is not bound to the published roots");
  const unsigned = unsignedAddressedEnvelope({
    options,
    matcher,
    policy: created.policy,
    policyCid: created.policyCid,
    policyRoot,
    enforcementRoot,
    attestedEnforcerBinding: registration.attestedEnforcerBinding,
    contentSourceDigestHex,
    expiry
  });
  unsignedShareEnvelopeV3Schema3.parse(unsigned);
  const envelopeSignature = await options.authority.sign(sha2562(textEncoder2.encode(`${ENVELOPE_V3_DOMAIN}${canonicalize2(unsigned)}`)));
  if (envelopeSignature.byteLength !== 64) throw new TypeError("v3 envelope signature must be Ed25519");
  const envelope = signedAddressedEnvelope(unsigned, options.authority.ownerDid, envelopeSignature);
  shareEnvelopeV3Schema3.parse(envelope);
  const envelopeBytes = textEncoder2.encode(canonicalize2(envelope));
  const envelopeKeyBytes = generateKey();
  const sealed = await seal(envelopeBytes, envelopeKeyBytes);
  const envelopeKey = toBase64Url(envelopeKeyBytes);
  if (sealed.blob.length > await linkBodyLimit()) {
    throw new AddressedShareOverLimitError({ policyCid: created.policyCid, policyRootCid: policyRoot.cid, enforcementRootCid: enforcementRoot.cid });
  }
  const links = await import("./links-UC4KTY2V.js");
  const { record } = await links.prepareLinkRecord({
    type: "share",
    sealed: { blob: sealed.blob, key: envelopeKeyBytes },
    issuerKey: { did: options.authority.ownerDid, sign: (digest3) => options.authority.sign(digest3) },
    apiOrigin: options.apiOrigin ?? links.DEFAULT_LINKS_API_ORIGIN,
    expiresAt: new Date(expiry),
    enforceServiceLife: false
  });
  const url = links.buildFullLink({ origin: options.shareOrigin, key: envelopeKeyBytes, record });
  const deliveryMaterial = {
    envelope,
    shareCid: sealed.cid,
    sealedEnvelope: toBase64Url(sealed.blob),
    envelopeKey
  };
  options.onDeliveryMaterial?.(deliveryMaterial);
  return publicationResult({
    options,
    url,
    envelopeCid: sealed.cid,
    matcher,
    policyCid: created.policyCid,
    policyRootCid: policyRoot.cid,
    enforcementRootCid: enforcementRoot.cid,
    enforcerDid: registration.attestedEnforcerBinding.enforcerDid,
    expiry,
    deliveryMaterial
  });
}
var ADDRESSED_SHARE_TOO_LARGE_MESSAGE = "This share is too large to send as a link, so nothing was shared. Use a shorter path or fewer folders.";
var AddressedShareOverLimitError = class extends SharePublishError {
  constructor(written) {
    super("max-bytes-exceeded", ADDRESSED_SHARE_TOO_LARGE_MESSAGE);
    this.written = written;
    this.name = "AddressedShareOverLimitError";
  }
};
async function linkBodyLimit() {
  return (await import("./links-UC4KTY2V.js")).MAX_LINK_BODY_BYTES;
}
var ROOT_CID_BOUND_CHARS = 128;
var NODE_TIMESTAMP_BOUND = "2026-01-01T00:00:00.123456789+00:00";
var ED25519_DID_KEY_CHARS = 56;
function rootAuthorizationBound(input) {
  const attenuation = {};
  for (const capability of input.capabilities) {
    attenuation[capability.resource] = capability.kind === "encryption" ? { [capability.action]: [{}] } : Object.fromEntries(capability.actions.map((action) => [action, [{ type: "xyz.tinycloud.resource/selector", kind: capability.selector, value: capability.resource }]]));
  }
  const facts = {
    role: input.role,
    mode: input.role === "policy-authority" ? "policy-source" : "conditional-mint",
    ownerDid: input.ownerDid,
    policyId: input.policyId,
    policyDigestHex: input.policyDigestHex,
    policyCid: input.policyCid,
    contentSourceDigestHex: input.contentSourceDigestHex,
    capabilityCeilingHashHex: input.capabilityCeilingHashHex,
    nativeProjectionHashHex: input.nativeProjectionHashHex,
    nodeAudience: input.nodeAudience,
    ...input.role === "policy-enforcement" ? { enforcerDid: input.audienceDid } : {}
  };
  const header = { alg: "EdDSA", jwk: { alg: "EdDSA", crv: "Ed25519", kty: "OKP", x: "A".repeat(43) }, typ: "JWT", ucv: "0.10.0" };
  const payload = {
    att: attenuation,
    aud: input.audienceDid,
    exp: Number.MAX_SAFE_INTEGER,
    fct: [facts],
    iss: `${input.ownerDid}#${input.ownerDid.slice("did:key:".length)}`,
    nbf: Number.MAX_SAFE_INTEGER,
    nnc: "A".repeat(36),
    prf: []
  };
  return `${toBase64Url(textEncoder2.encode(canonicalize2(header)))}.${toBase64Url(textEncoder2.encode(canonicalize2(payload)))}.${"A".repeat(86)}`;
}
async function sealedBodyUpperBound(options) {
  const plan = addressedPlan(options);
  const signature = new Uint8Array(64);
  const created = await createPolicy({ ...options, authority: { ownerDid: options.ownerDid, sign: async () => signature } }, plan.capabilities);
  const common = {
    ownerDid: options.ownerDid,
    policyId: created.policy.policyId,
    policyDigestHex: created.policyDigestHex,
    policyCid: created.policyCid,
    contentSourceDigestHex: plan.contentSourceDigestHex,
    capabilityCeilingHashHex: plan.capabilityCeilingHashHex,
    nativeProjectionHashHex: plan.nativeProjectionHashHex,
    nodeAudience: options.nodeAudience,
    capabilities: plan.capabilities
  };
  const policyRoot = {
    cid: "b".repeat(ROOT_CID_BOUND_CHARS),
    role: "policy-authority",
    authorization: rootAuthorizationBound({ ...common, role: "policy-authority", audienceDid: `did:tinycloud:policy:${created.policyDigestHex}` })
  };
  const enforcementRoot = {
    cid: "b".repeat(ROOT_CID_BOUND_CHARS),
    role: "policy-enforcement",
    authorization: rootAuthorizationBound({ ...common, role: "policy-enforcement", audienceDid: options.enforcerDid })
  };
  const nodeDid = options.enforcerDid.padEnd(ED25519_DID_KEY_CHARS, "z");
  const unsigned = unsignedAddressedEnvelope({
    options,
    matcher: options.matcher,
    policy: created.policy,
    policyCid: created.policyCid,
    policyRoot,
    enforcementRoot,
    attestedEnforcerBinding: {
      schema: "xyz.tinycloud.policy/attested-enforcer/v2",
      enforcerDid: nodeDid,
      nodeAudience: nodeDid,
      attestationBindingDigestHex: "f".repeat(64),
      issuedAt: NODE_TIMESTAMP_BOUND,
      expiresAt: NODE_TIMESTAMP_BOUND,
      signature: { suite: "Ed25519", signerDid: nodeDid, value: "A".repeat(86) }
    },
    contentSourceDigestHex: plan.contentSourceDigestHex,
    expiry: plan.expiry
  });
  const envelope = signedAddressedEnvelope(unsigned, options.ownerDid, signature);
  return (await seal(textEncoder2.encode(canonicalize2(envelope)), generateKey())).blob.length;
}
async function assertSealedBodyFits(options) {
  if (await sealedBodyUpperBound(options) > await linkBodyLimit()) throw new SharePublishError("max-bytes-exceeded", ADDRESSED_SHARE_TOO_LARGE_MESSAGE);
}
async function addressedShareBodyUpperBound(input) {
  const { target, credentialRequirement } = prepareAddressedShare(input);
  const deliveryEmail = input.deliveryEmail ?? (target.kind === "email" && isEnvelopeDeliveryEmail2(target.address) ? target.address : void 0);
  const artifactStorage = "artifactId" in input.storage ? input.storage : void 0;
  const path = "path" in input.storage ? input.storage.path : `${ARTIFACT_ROOT2}/${input.storage.artifactId}/versions/${Number.MAX_SAFE_INTEGER}/${input.storage.storageName}`;
  const keyPath = pathBoundKeyPath(input.shareId);
  assertEncryptionNetwork(input.encryptionNetwork);
  if (input.encryptionKeyPath !== void 0 && input.encryptionKeyPath !== keyPath) throw new AddressedContentSourceError("key-path-mismatch", "addressed content source key path must be share/<shareId> of this share");
  const contentSource = {
    shareId: input.shareId,
    kvResource: `${input.spaceId}/kv/${path}`,
    selector: input.resource.kind,
    encryptionNetwork: input.encryptionNetwork,
    encryptionKeyPath: keyPath,
    encryptedSymmetricKeyDigestHex: "f".repeat(64),
    keyVersion: Number.MAX_SAFE_INTEGER,
    mode: "immutable",
    initialCiphertextDigestHex: "f".repeat(64)
  };
  const artifactPin = artifactStorage === void 0 ? void 0 : {
    v: 1,
    artifactId: artifactStorage.artifactId,
    version: Number.MAX_SAFE_INTEGER,
    manifestSha256: "f".repeat(64),
    files: [{ path: artifactStorage.storageName, sha256: "f".repeat(64), bytes: Number.MAX_SAFE_INTEGER }]
  };
  return sealedBodyUpperBound({
    shareId: input.shareId,
    nodeOrigin: input.nodeOrigin,
    nodeAudience: input.nodeAudience,
    enforcerDid: input.enforcerDid,
    spaceId: input.spaceId,
    actions: input.actions,
    policyActions: input.policyActions,
    resource: { kind: input.resource.kind, path },
    contentSource,
    ...artifactPin === void 0 ? {} : { artifactPin },
    ...credentialRequirement === void 0 ? {} : { credentialRequirement },
    ...deliveryEmail === void 0 ? {} : { deliveryEmail },
    ...input.artifact === void 0 ? {} : { artifact: input.artifact },
    filename: canonicalShareFilename2(input.filename),
    mediaType: input.mediaType,
    byteLength: input.byteLength,
    expiresAt: input.expiresAt,
    matcher: targetMatcher(target),
    ownerDid: input.ownerDid
  });
}
async function assertAddressedShareFits(input) {
  if (await addressedShareBodyUpperBound(input) > await linkBodyLimit()) throw new SharePublishError("max-bytes-exceeded", ADDRESSED_SHARE_TOO_LARGE_MESSAGE);
}
var base3222 = rfc464822({
  prefix: "b",
  name: "base32",
  alphabet: "abcdefghijklmnopqrstuvwxyz234567",
  bitsPerChar: 5
});
var base32upper22 = rfc464822({
  prefix: "B",
  name: "base32upper",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567",
  bitsPerChar: 5
});
var base32pad22 = rfc464822({
  prefix: "c",
  name: "base32pad",
  alphabet: "abcdefghijklmnopqrstuvwxyz234567=",
  bitsPerChar: 5
});
var base32padupper22 = rfc464822({
  prefix: "C",
  name: "base32padupper",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567=",
  bitsPerChar: 5
});
var base32hex22 = rfc464822({
  prefix: "v",
  name: "base32hex",
  alphabet: "0123456789abcdefghijklmnopqrstuv",
  bitsPerChar: 5
});
var base32hexupper22 = rfc464822({
  prefix: "V",
  name: "base32hexupper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUV",
  bitsPerChar: 5
});
var base32hexpad22 = rfc464822({
  prefix: "t",
  name: "base32hexpad",
  alphabet: "0123456789abcdefghijklmnopqrstuv=",
  bitsPerChar: 5
});
var base32hexpadupper22 = rfc464822({
  prefix: "T",
  name: "base32hexpadupper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUV=",
  bitsPerChar: 5
});
var base32z22 = rfc464822({
  prefix: "h",
  name: "base32z",
  alphabet: "ybndrfg8ejkmcpqxot1uwisza345h769",
  bitsPerChar: 5
});
var base3622 = baseX22({
  prefix: "k",
  name: "base36",
  alphabet: "0123456789abcdefghijklmnopqrstuvwxyz"
});
var base36upper22 = baseX22({
  prefix: "K",
  name: "base36upper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
});
var encode_122 = encode42;
var MSB22 = 128;
var REST22 = 127;
var MSBALL22 = ~REST22;
var INT22 = Math.pow(2, 31);
function encode42(num, out, offset) {
  out = out || [];
  offset = offset || 0;
  var oldOffset = offset;
  while (num >= INT22) {
    out[offset++] = num & 255 | MSB22;
    num /= 128;
  }
  while (num & MSBALL22) {
    out[offset++] = num & 255 | MSB22;
    num >>>= 7;
  }
  out[offset] = num | 0;
  encode42.bytes = offset - oldOffset + 1;
  return out;
}
var decode62 = read22;
var MSB$122 = 128;
var REST$122 = 127;
function read22(buf, offset) {
  var res = 0, offset = offset || 0, shift = 0, counter = offset, b, l = buf.length;
  do {
    if (counter >= l) {
      read22.bytes = 0;
      throw new RangeError("Could not decode varint");
    }
    b = buf[counter++];
    res += shift < 28 ? (b & REST$122) << shift : (b & REST$122) * Math.pow(2, shift);
    shift += 7;
  } while (b >= MSB$122);
  read22.bytes = counter - offset;
  return res;
}
var N122 = Math.pow(2, 7);
var N222 = Math.pow(2, 14);
var N322 = Math.pow(2, 21);
var N422 = Math.pow(2, 28);
var N522 = Math.pow(2, 35);
var N622 = Math.pow(2, 42);
var N722 = Math.pow(2, 49);
var N822 = Math.pow(2, 56);
var N922 = Math.pow(2, 63);
var length22 = function(value) {
  return value < N122 ? 1 : value < N222 ? 2 : value < N322 ? 3 : value < N422 ? 4 : value < N522 ? 5 : value < N622 ? 6 : value < N722 ? 7 : value < N822 ? 8 : value < N922 ? 9 : 10;
};
var varint22 = {
  encode: encode_122,
  decode: decode62,
  encodingLength: length22
};
var _brrp_varint22 = varint22;
var varint_default22 = _brrp_varint22;
function decode7(data, offset = 0) {
  const code32 = varint_default22.decode(data, offset);
  return [code32, varint_default22.decode.bytes];
}
function encodeTo22(int, target, offset = 0) {
  varint_default22.encode(int, target, offset);
  return target;
}
function encodingLength22(int) {
  return varint_default22.encodingLength(int);
}
function create22(code32, digest3) {
  const size = digest3.byteLength;
  const sizeOffset = encodingLength22(code32);
  const digestOffset = sizeOffset + encodingLength22(size);
  const bytes3 = new Uint8Array(digestOffset + size);
  encodeTo22(code32, bytes3, 0);
  encodeTo22(size, bytes3, sizeOffset);
  bytes3.set(digest3, digestOffset);
  return new Digest22(code32, size, digest3, bytes3);
}
function decode8(multihash) {
  const bytes3 = coerce32(multihash);
  const [code32, sizeOffset] = decode7(bytes3);
  const [size, digestOffset] = decode7(bytes3.subarray(sizeOffset));
  const digest3 = bytes3.subarray(sizeOffset + digestOffset);
  if (digest3.byteLength !== size) {
    throw new Error("Incorrect length");
  }
  return new Digest22(code32, size, digest3, bytes3);
}
function equals42(a, b) {
  if (a === b) {
    return true;
  } else {
    const data = b;
    return a.code === data.code && a.size === data.size && data.bytes instanceof Uint8Array && equals32(a.bytes, data.bytes);
  }
}
var Digest22 = class {
  code;
  size;
  digest;
  bytes;
  /**
   * Creates a multihash digest.
   */
  constructor(code32, size, digest3, bytes3) {
    this.code = code32;
    this.size = size;
    this.digest = digest3;
    this.bytes = bytes3;
  }
};
function format22(link2, base33) {
  const { bytes: bytes3, version } = link2;
  switch (version) {
    case 0:
      return toStringV022(bytes3, baseCache22(link2), base33 ?? base58btc22.encoder);
    default:
      return toStringV122(bytes3, baseCache22(link2), base33 ?? base3222.encoder);
  }
}
var cache22 = /* @__PURE__ */ new WeakMap();
function baseCache22(cid2) {
  const baseCache32 = cache22.get(cid2);
  if (baseCache32 == null) {
    const baseCache4 = /* @__PURE__ */ new Map();
    cache22.set(cid2, baseCache4);
    return baseCache4;
  }
  return baseCache32;
}
var CID22 = class _CID22 {
  code;
  version;
  multihash;
  bytes;
  "/";
  /**
   * @param version - Version of the CID
   * @param code - Code of the codec content is encoded in, see https://github.com/multiformats/multicodec/blob/master/table.csv
   * @param multihash - (Multi)hash of the of the content.
   */
  constructor(version, code32, multihash, bytes3) {
    this.code = code32;
    this.version = version;
    this.multihash = multihash;
    this.bytes = bytes3;
    this["/"] = bytes3;
  }
  /**
   * Signalling `cid.asCID === cid` has been replaced with `cid['/'] === cid.bytes`
   * please either use `CID.asCID(cid)` or switch to new signalling mechanism
   *
   * @deprecated
   */
  get asCID() {
    return this;
  }
  // ArrayBufferView
  get byteOffset() {
    return this.bytes.byteOffset;
  }
  // ArrayBufferView
  get byteLength() {
    return this.bytes.byteLength;
  }
  toV0() {
    switch (this.version) {
      case 0: {
        return this;
      }
      case 1: {
        const { code: code32, multihash } = this;
        if (code32 !== DAG_PB_CODE22) {
          throw new Error("Cannot convert a non dag-pb CID to CIDv0");
        }
        if (multihash.code !== SHA_256_CODE22) {
          throw new Error("Cannot convert non sha2-256 multihash CID to CIDv0");
        }
        return _CID22.createV0(multihash);
      }
      default: {
        throw Error(`Can not convert CID version ${this.version} to version 0. This is a bug please report`);
      }
    }
  }
  toV1() {
    switch (this.version) {
      case 0: {
        const { code: code32, digest: digest3 } = this.multihash;
        const multihash = create22(code32, digest3);
        return _CID22.createV1(this.code, multihash);
      }
      case 1: {
        return this;
      }
      default: {
        throw Error(`Can not convert CID version ${this.version} to version 1. This is a bug please report`);
      }
    }
  }
  equals(other) {
    return _CID22.equals(this, other);
  }
  static equals(self, other) {
    const unknown = other;
    return unknown != null && self.code === unknown.code && self.version === unknown.version && equals42(self.multihash, unknown.multihash);
  }
  toString(base33) {
    return format22(this, base33);
  }
  toJSON() {
    return { "/": format22(this) };
  }
  link() {
    return this;
  }
  [Symbol.toStringTag] = "CID";
  // Legacy
  [/* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom")]() {
    return `CID(${this.toString()})`;
  }
  /**
   * Takes any input `value` and returns a `CID` instance if it was
   * a `CID` otherwise returns `null`. If `value` is instanceof `CID`
   * it will return value back. If `value` is not instance of this CID
   * class, but is compatible CID it will return new instance of this
   * `CID` class. Otherwise returns null.
   *
   * This allows two different incompatible versions of CID library to
   * co-exist and interop as long as binary interface is compatible.
   */
  static asCID(input) {
    if (input == null) {
      return null;
    }
    const value = input;
    if (value instanceof _CID22) {
      return value;
    } else if (value["/"] != null && value["/"] === value.bytes || value.asCID === value) {
      const { version, code: code32, multihash, bytes: bytes3 } = value;
      return new _CID22(version, code32, multihash, bytes3 ?? encodeCID22(version, code32, multihash.bytes));
    } else if (value[cidSymbol22] === true) {
      const { version, multihash, code: code32 } = value;
      const digest3 = decode8(multihash);
      return _CID22.create(version, code32, digest3);
    } else {
      return null;
    }
  }
  /**
   * @param version - Version of the CID
   * @param code - Code of the codec content is encoded in, see https://github.com/multiformats/multicodec/blob/master/table.csv
   * @param digest - (Multi)hash of the of the content.
   */
  static create(version, code32, digest3) {
    if (typeof code32 !== "number") {
      throw new Error("String codecs are no longer supported");
    }
    if (!(digest3.bytes instanceof Uint8Array)) {
      throw new Error("Invalid digest");
    }
    switch (version) {
      case 0: {
        if (code32 !== DAG_PB_CODE22) {
          throw new Error(`Version 0 CID must use dag-pb (code: ${DAG_PB_CODE22}) block encoding`);
        } else {
          return new _CID22(version, code32, digest3, digest3.bytes);
        }
      }
      case 1: {
        const bytes3 = encodeCID22(version, code32, digest3.bytes);
        return new _CID22(version, code32, digest3, bytes3);
      }
      default: {
        throw new Error("Invalid version");
      }
    }
  }
  /**
   * Simplified version of `create` for CIDv0.
   */
  static createV0(digest3) {
    return _CID22.create(0, DAG_PB_CODE22, digest3);
  }
  /**
   * Simplified version of `create` for CIDv1.
   *
   * @param code - Content encoding format code.
   * @param digest - Multihash of the content.
   */
  static createV1(code32, digest3) {
    return _CID22.create(1, code32, digest3);
  }
  /**
   * Decoded a CID from its binary representation. The byte array must contain
   * only the CID with no additional bytes.
   *
   * An error will be thrown if the bytes provided do not contain a valid
   * binary representation of a CID.
   */
  static decode(bytes3) {
    const [cid2, remainder] = _CID22.decodeFirst(bytes3);
    if (remainder.length !== 0) {
      throw new Error("Incorrect length");
    }
    return cid2;
  }
  /**
   * Decoded a CID from its binary representation at the beginning of a byte
   * array.
   *
   * Returns an array with the first element containing the CID and the second
   * element containing the remainder of the original byte array. The remainder
   * will be a zero-length byte array if the provided bytes only contained a
   * binary CID representation.
   */
  static decodeFirst(bytes3) {
    const specs = _CID22.inspectBytes(bytes3);
    const prefixSize = specs.size - specs.multihashSize;
    const multihashBytes = coerce32(bytes3.subarray(prefixSize, prefixSize + specs.multihashSize));
    if (multihashBytes.byteLength !== specs.multihashSize) {
      throw new Error("Incorrect length");
    }
    const digestBytes3 = multihashBytes.subarray(specs.multihashSize - specs.digestSize);
    const digest3 = new Digest22(specs.multihashCode, specs.digestSize, digestBytes3, multihashBytes);
    const cid2 = specs.version === 0 ? _CID22.createV0(digest3) : _CID22.createV1(specs.codec, digest3);
    return [cid2, bytes3.subarray(specs.size)];
  }
  /**
   * Inspect the initial bytes of a CID to determine its properties.
   *
   * Involves decoding up to 4 varints. Typically this will require only 4 to 6
   * bytes but for larger multicodec code values and larger multihash digest
   * lengths these varints can be quite large. It is recommended that at least
   * 10 bytes be made available in the `initialBytes` argument for a complete
   * inspection.
   */
  static inspectBytes(initialBytes) {
    let offset = 0;
    const next = () => {
      const [i, length32] = decode7(initialBytes.subarray(offset));
      offset += length32;
      return i;
    };
    let version = next();
    let codec = DAG_PB_CODE22;
    if (version === 18) {
      version = 0;
      offset = 0;
    } else {
      codec = next();
    }
    if (version !== 0 && version !== 1) {
      throw new RangeError(`Invalid CID version ${version}`);
    }
    const prefixSize = offset;
    const multihashCode = next();
    const digestSize = next();
    const size = offset + digestSize;
    const multihashSize = size - prefixSize;
    return { version, codec, multihashCode, digestSize, multihashSize, size };
  }
  /**
   * Takes cid in a string representation and creates an instance. If `base`
   * decoder is not provided will use a default from the configuration. It will
   * throw an error if encoding of the CID is not compatible with supplied (or
   * a default decoder).
   */
  static parse(source, base33) {
    const [prefix, bytes3] = parseCIDtoBytes22(source, base33);
    const cid2 = _CID22.decode(bytes3);
    if (cid2.version === 0 && source[0] !== "Q") {
      throw Error("Version 0 CID string must not include multibase prefix");
    }
    baseCache22(cid2).set(prefix, source);
    return cid2;
  }
};
function parseCIDtoBytes22(source, base33) {
  switch (source[0]) {
    // CIDv0 is parsed differently
    case "Q": {
      const decoder = base33 ?? base58btc22;
      return [
        base58btc22.prefix,
        decoder.decode(`${base58btc22.prefix}${source}`)
      ];
    }
    case base58btc22.prefix: {
      const decoder = base33 ?? base58btc22;
      return [base58btc22.prefix, decoder.decode(source)];
    }
    case base3222.prefix: {
      const decoder = base33 ?? base3222;
      return [base3222.prefix, decoder.decode(source)];
    }
    case base3622.prefix: {
      const decoder = base33 ?? base3622;
      return [base3622.prefix, decoder.decode(source)];
    }
    default: {
      if (base33 == null) {
        throw Error("To parse non base32, base36 or base58btc encoded CID multibase decoder must be provided");
      }
      return [source[0], base33.decode(source)];
    }
  }
}
function toStringV022(bytes3, cache32, base33) {
  const { prefix } = base33;
  if (prefix !== base58btc22.prefix) {
    throw Error(`Cannot string encode V0 in ${base33.name} encoding`);
  }
  const cid2 = cache32.get(prefix);
  if (cid2 == null) {
    const cid3 = base33.encode(bytes3).slice(1);
    cache32.set(prefix, cid3);
    return cid3;
  } else {
    return cid2;
  }
}
function toStringV122(bytes3, cache32, base33) {
  const { prefix } = base33;
  const cid2 = cache32.get(prefix);
  if (cid2 == null) {
    const cid3 = base33.encode(bytes3);
    cache32.set(prefix, cid3);
    return cid3;
  } else {
    return cid2;
  }
}
var DAG_PB_CODE22 = 112;
var SHA_256_CODE22 = 18;
function encodeCID22(version, code32, multihash) {
  const codeOffset = encodingLength22(version);
  const hashOffset = codeOffset + encodingLength22(code32);
  const bytes3 = new Uint8Array(hashOffset + multihash.byteLength);
  encodeTo22(version, bytes3, 0);
  encodeTo22(code32, bytes3, codeOffset);
  bytes3.set(multihash, hashOffset);
  return bytes3;
}
var cidSymbol22 = /* @__PURE__ */ Symbol.for("@ipld/js-cid/CID");
var MAX_CONTENT_BYTES = 100 * 1024 * 1024;
function historyRecordForPublishedShare(result, now = /* @__PURE__ */ new Date()) {
  const target = result.metadata.target.kind;
  const supplied = result.metadata.recipientMatcher;
  let matcher;
  if (supplied?.kind === "recipientDid" && typeof supplied.value === "string") matcher = { kind: "recipientDid", value: supplied.value };
  else if (supplied?.kind === "exactEmail" && typeof supplied.value === "string") matcher = { kind: "exactEmail", value: supplied.value };
  else if (supplied?.kind === "emailDomain" && typeof supplied.value === "string") matcher = { kind: "emailDomain", value: supplied.value };
  else if (target !== "bearer") throw new TypeError("addressed publication is missing its recipient binding");
  else matcher = { kind: "bearer" };
  return {
    shareId: result.metadata.shareId,
    target: result.metadata.target,
    resource: result.metadata.resource,
    actions: result.metadata.actions.map(
      (action) => action === "read" ? "tinycloud.kv/get" : action === "list" ? "tinycloud.kv/list" : action === "edit" ? "tinycloud.kv/put" : action
    ),
    recipientMatcher: matcher,
    targetKind: target,
    ...result.metadata.registrationCid === void 0 ? {} : { registrationCid: result.metadata.registrationCid },
    ...result.metadata.policyCid === void 0 ? {} : { policyCid: result.metadata.policyCid },
    ...result.metadata.ownerDelegationCid === void 0 ? {} : { ownerDelegationCid: result.metadata.ownerDelegationCid },
    ...result.metadata.enforcementDelegationCid === void 0 ? {} : { enforcementDelegationCid: result.metadata.enforcementDelegationCid },
    ...result.metadata.ownerDid === void 0 ? {} : { ownerDid: result.metadata.ownerDid },
    ...result.metadata.shareKeyDid === void 0 ? {} : { shareKeyDid: result.metadata.shareKeyDid },
    ...result.metadata.enforcerDid === void 0 ? {} : { enforcerDid: result.metadata.enforcerDid },
    ...result.metadata.envelopeCid === void 0 ? {} : { envelopeCid: result.metadata.envelopeCid },
    ...result.metadata.shareCid === void 0 ? {} : { shareCid: result.metadata.shareCid },
    registeredAt: now.toISOString(),
    expiresAt: result.metadata.expiresAt,
    ...result.metadata.renewal === void 0 ? {} : { renewal: { ...result.metadata.renewal } },
    link: result.url,
    ...result.deliveryMaterial === void 0 ? {} : { deliveryMaterial: result.deliveryMaterial },
    ...result.metadata.display.filename === void 0 ? {} : { filename: result.metadata.display.filename }
  };
}
var ShareNotifyError = class extends Error {
  constructor(message = "share delivery did not complete", reason) {
    super(message);
    this.reason = reason;
    this.name = "ShareNotifyError";
  }
  code = "delivery-failed";
};
function recipientMatchesShareRecord(record, recipient) {
  const matcher = record.recipientMatcher;
  const mailbox = canonicalMailbox2(recipient);
  if (mailbox === void 0) return false;
  if (matcher.kind === "exactEmail") return canonicalMailbox2(matcher.value)?.email === mailbox.email;
  if (matcher.kind === "emailDomain") return mailbox.domain === matcher.value;
  return false;
}
function shareDeliveryWindowExpiresAt(record) {
  const expiresAt = Math.min(Date.parse(record.expiresAt), Date.parse(record.registeredAt) + 5 * 60 * 1e3);
  if (!Number.isFinite(expiresAt)) throw new ShareNotifyError("share delivery history has invalid timestamps");
  return expiresAt;
}
async function notifyShare(input) {
  const mailbox = canonicalMailbox2(input.recipient);
  if (!input.shareId || mailbox === void 0) throw new ShareNotifyError("recipient is invalid");
  const recipient = mailbox.email;
  if (input.record !== void 0 && !recipientMatchesShareRecord(input.record, recipient)) {
    throw new ShareNotifyError("recipient does not match the stored share target");
  }
  const idempotencyKey = input.idempotencyKey ?? await defaultIdempotencyKey(input.shareId, recipient);
  const attemptsLimit = input.maxAttempts ?? 3;
  if (!Number.isSafeInteger(attemptsLimit) || attemptsLimit < 1 || attemptsLimit > 8) throw new ShareNotifyError("maxAttempts is invalid");
  if (input.signal?.aborted) throw new ShareNotifyError("share delivery was cancelled");
  if (input.checkDeliveryWindow && input.record !== void 0 && shareDeliveryWindowExpiresAt(input.record) <= Date.now()) {
    return {
      protocol: "tinycloud-share",
      version: 1,
      shareId: input.shareId,
      state: "partial-failure",
      idempotencyKey,
      attempts: 1,
      retryable: false,
      reason: "delivery-window-expired"
    };
  }
  let attempts = 0;
  while (attempts < attemptsLimit) {
    if (input.signal?.aborted) throw new ShareNotifyError("share delivery was cancelled");
    attempts += 1;
    try {
      const state = await input.adapter.deliver({ shareId: input.shareId, recipient, idempotencyKey, ...input.record === void 0 ? {} : { record: input.record }, ...input.signal === void 0 ? {} : { signal: input.signal } });
      return {
        protocol: "tinycloud-share",
        version: 1,
        shareId: input.shareId,
        state: state === "delivered" && input.record?.deliveredRecipients?.includes(recipient) ? "already-delivered" : state,
        idempotencyKey,
        attempts
      };
    } catch (error) {
      if (error instanceof ShareNotifyError && error.reason === "delivery-window-expired") {
        return {
          protocol: "tinycloud-share",
          version: 1,
          shareId: input.shareId,
          state: "partial-failure",
          idempotencyKey,
          attempts,
          retryable: false,
          reason: "delivery-window-expired"
        };
      }
      const refused = error !== null && typeof error === "object" && "code" in error && error.code === "delivery-authorization-invalid";
      if (refused || error !== null && typeof error === "object" && "status" in error && (error.status === 401 || error.status === 403)) {
        return {
          protocol: "tinycloud-share",
          version: 1,
          shareId: input.shareId,
          state: "partial-failure",
          idempotencyKey,
          attempts,
          retryable: false
        };
      }
    }
  }
  return { protocol: "tinycloud-share", version: 1, shareId: input.shareId, state: "partial-failure", idempotencyKey, attempts, retryable: true };
}
async function defaultIdempotencyKey(shareId, recipient) {
  const canonicalRecipient = canonicalize2(recipient.trim().toLowerCase());
  const digest3 = new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonicalRecipient)
  ));
  return `tinycloud-share:${shareId}:${toBase64Url(digest3)}`;
}
var CredentialInvitationError = class extends Error {
  constructor(code32, message) {
    super(message);
    this.code = code32;
    this.name = "CredentialInvitationError";
  }
};
function canonicalOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new CredentialInvitationError(
      "invalid-origin",
      "credential invitation origin is invalid"
    );
  }
  if (url.origin !== value || url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "" || url.protocol !== "https:")
    throw new CredentialInvitationError(
      "invalid-origin",
      "credential invitation origin is invalid"
    );
  return url.origin;
}
function object2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var MAX_INVITATION_LINK_BYTES = 512;
async function validateReceipt(receipt, shareUrl) {
  if (!object2(receipt) || !object2(receipt.request) || !object2(receipt.admission) || !object2(receipt.proof)) {
    throw new CredentialInvitationError(
      "invalid-receipt",
      "credential invitation receipt is invalid"
    );
  }
  if (receipt.request.returnLink !== shareUrl) {
    throw new CredentialInvitationError(
      "invalid-receipt",
      "credential invitation is not bound to the share link"
    );
  }
  const links = await import("./links-UC4KTY2V.js");
  try {
    const origin = new URL(shareUrl).origin;
    const parsed = links.parseLink(shareUrl, { trustedOrigins: [origin] });
    if (parsed.form !== "short" || parsed.pathType !== "share" || shareUrl.length > MAX_INVITATION_LINK_BYTES || shareUrl !== links.buildShortLink({ origin, type: "share", id: parsed.id, key: parsed.key, bodyCid: parsed.c })) {
      throw new Error("not a short share link");
    }
  } catch {
    throw new CredentialInvitationError(
      "invalid-receipt",
      "credential invitation share link must be a short share link"
    );
  }
}
async function deliverCredentialInvitation(input) {
  const credentialsOrigin = canonicalOrigin(input.credentialsOrigin);
  await validateReceipt(input.receipt, input.shareUrl);
  const fetchFn = input.fetchFn ?? globalThis.fetch;
  let response;
  try {
    response = await fetchWithoutRedirect(fetchFn, `${credentialsOrigin}/v1/credential-invitations`, {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: {
        accept: "application/json",
        "content-type": "application/json"
      },
      body: JSON.stringify(input.receipt),
      ...input.signal === void 0 ? {} : { signal: input.signal }
    });
  } catch {
    throw new CredentialInvitationError(
      "transport",
      "credential invitation delivery is unavailable"
    );
  }
  if (response.status !== 202) {
    throw new CredentialInvitationError(
      "rejected",
      "credential invitation delivery was not accepted"
    );
  }
  let body;
  try {
    body = await response.json();
  } catch {
    throw new CredentialInvitationError(
      "invalid-response",
      "credential invitation response is invalid"
    );
  }
  if (!object2(body) || Object.keys(body).length !== 1 || body.status !== "accepted") {
    throw new CredentialInvitationError(
      "invalid-response",
      "credential invitation response is invalid"
    );
  }
  return { status: "accepted" };
}
var ShareRevocationIncompleteError = class extends Error {
  constructor(revoked, failed) {
    super(`share revocation incomplete: ${failed.map((failure) => failure.targetRole).join(", ")} not revoked`);
    this.revoked = revoked;
    this.failed = failed;
    this.name = "ShareRevocationIncompleteError";
  }
};
function targetKind2(record) {
  if (record.targetKind !== void 0) return record.targetKind;
  return record.recipientMatcher.kind === "exactEmail" ? "email" : record.recipientMatcher.kind === "emailDomain" ? "emailDomain" : record.recipientMatcher.kind === "recipientDid" ? "recipientDid" : "bearer";
}
function policyNodeAudience(record) {
  const envelope = record.deliveryMaterial?.envelope;
  if (typeof envelope !== "object" || envelope === null || Array.isArray(envelope)) return record.target.nodeAudience;
  const binding = envelope.attestedEnforcerBinding;
  if (typeof binding !== "object" || binding === null || Array.isArray(binding)) return record.target.nodeAudience;
  const nodeAudience = binding.nodeAudience;
  return typeof nodeAudience === "string" ? nodeAudience : record.target.nodeAudience;
}
async function revokeShare(input) {
  const target = targetKind2(input.record);
  if (input.adapter === void 0) return { state: "unsupported", target, reason: "node revocation authority is required", code: "unsupported-target" };
  let delegationCid;
  let roots;
  if (target === "bearer") {
    const scope = input.scope ?? "direct";
    const selected = scope === "ancestor" ? input.record.ownerDelegationCid : input.record.enforcementDelegationCid;
    if (selected === void 0) return { state: "unsupported", target, reason: "share has no node-enforced delegation receipt", code: "unsupported-target" };
    if (input.adapter.revokeDelegation === void 0) return { state: "unsupported", target, reason: "native delegation revocation authority is required", code: "unsupported-target" };
    await input.adapter.revokeDelegation({ delegationCid: selected, scope, record: input.record });
    delegationCid = selected;
  } else {
    const requests = [
      [input.record.enforcementDelegationCid, "policy-enforcement"],
      [input.record.ownerDelegationCid, "policy-authority"]
    ].flatMap(([rootCid, targetRole]) => rootCid === void 0 ? [] : [{ rootCid, targetRole }]);
    const first = requests[0];
    if (first === void 0) return { state: "unsupported", target, reason: "share has no node-enforced delegation receipt", code: "unsupported-target" };
    const ownerDid = input.record.ownerDid;
    if (ownerDid === void 0) return { state: "unsupported", target, reason: "share has no Policy/v3 owner receipt", code: "unsupported-target" };
    const revokePolicyRoot = input.adapter.revokePolicyRoot;
    if (revokePolicyRoot === void 0) return { state: "unsupported", target, reason: "Policy/v3 root revocation authority is required", code: "unsupported-target" };
    const nodeAudience = policyNodeAudience(input.record);
    roots = [];
    const failed = [];
    for (const request of requests) {
      try {
        const outcome = await revokePolicyRoot({ ...request, ownerDid, nodeOrigin: input.record.target.origin, nodeAudience });
        if (outcome === "left-live") {
          if (request.targetRole !== "policy-authority") throw new Error("the enforcement root cannot be left live");
          roots.push({ rootCid: request.rootCid, targetRole: "policy-authority", state: "left-live", expiresAt: input.record.expiresAt });
        } else if (outcome === void 0) {
          roots.push({ ...request, state: "revoked" });
        } else {
          throw new Error("root revocation returned an unknown outcome");
        }
      } catch (error) {
        failed.push({ ...request, error });
      }
    }
    const revoked = roots.flatMap((root) => root.state === "revoked" ? [root.rootCid] : []);
    if (failed.length > 0 || revoked.length === 0) {
      throw new ShareRevocationIncompleteError(revoked, failed.length > 0 ? failed : roots.map((root) => ({ rootCid: root.rootCid, targetRole: root.targetRole, error: new Error("no root was revoked") })));
    }
    delegationCid = first.rootCid;
  }
  let revokedAt = input.record.revokedAt ?? (input.now?.() ?? /* @__PURE__ */ new Date()).toISOString();
  if (input.records?.update !== void 0) {
    const updated = await input.records.update(input.record.shareId, (record) => ({ ...record, revokedAt: record.revokedAt ?? revokedAt }));
    revokedAt = updated?.revokedAt ?? revokedAt;
  } else if (input.records !== void 0) {
    const latest = await input.records.get(input.record.shareId);
    revokedAt = latest?.revokedAt ?? revokedAt;
    await input.records.put({ ...latest ?? input.record, revokedAt });
  }
  return { state: "revoked", target, delegationCid, ...roots === void 0 ? {} : { roots }, revokedAt };
}
function redactRecord(record, revealLink, link2) {
  const matcher = record.recipientMatcher;
  const revealedLink = revealLink ? link2 ?? record.link : void 0;
  return {
    shareId: record.shareId,
    target: matcher.kind === "exactEmail" ? "email" : matcher.kind === "emailDomain" ? "email-domain" : matcher.kind === "recipientDid" ? "recipient-did" : "bearer",
    ...matcher.kind === "exactEmail" ? { recipient: matcher.value } : matcher.kind === "emailDomain" ? { recipient: `*@${matcher.value}` } : matcher.kind === "recipientDid" ? { recipient: matcher.value } : {},
    expiresAt: record.expiresAt,
    revoked: record.revokedAt !== void 0,
    ...revealedLink === void 0 ? {} : { link: revealedLink }
  };
}
async function listShares(storage) {
  const records = await storage.list();
  return records.map((record) => redactRecord(record, false));
}
async function showShare(input) {
  const record = await input.storage.get(input.shareId);
  if (record === void 0) throw new Error("share not found");
  return redactRecord(record, input.revealLink === true, input.link);
}
var SHARE_V2_PROTOCOL = Object.freeze({
  challengeDomain: "xyz.tinycloud.share/policy-challenge/v2\0",
  sessionDomain: "xyz.tinycloud.share/policy-session/v2\0",
  invocationDomain: "xyz.tinycloud.share/invocation/v2\0",
  readResponseDomain: "xyz.tinycloud.share/read-response/v2\0",
  holderBindingDomain: "xyz.tinycloud.share/email-claim-holder-binding/v1\0",
  holderBindingName: "holderBinding",
  holderBindingType: "TinyCloudEmailClaimHolderBinding",
  holderBindingVersion: 1
});
var MAGIC_V3 = new TextEncoder().encode("TCW3");
var INFO_V3 = new TextEncoder().encode("tinycloud.encryption.key-wrap/v3");
var HEADER_FIELDS = [
  "aead",
  "alg",
  "ephemeralPublicKey",
  "kdf",
  "kem",
  "kemCiphertext",
  "keyPath",
  "keyVersion",
  "metadata",
  "networkId",
  "purpose",
  "recipientKemKeyId",
  "recipientPublicKey",
  "salt",
  "v"
].join(",");
var DOMAIN = SHARE_V2_PROTOCOL.challengeDomain;
var PRESENTATION_DOMAIN = SHARE_V2_PROTOCOL.sessionDomain;
var SESSION_DOMAIN = SHARE_V2_PROTOCOL.sessionDomain;
var INVOCATION_DOMAIN = SHARE_V2_PROTOCOL.invocationDomain;

// src/share/adapters.ts
import {
  DEFAULT_TINYCLOUD_FALLBACK_HOST,
  LocationRecordValidationError,
  LocationRegistryHttpError,
  parseSignedCompactUcanAttenuation,
  parseSignedSiweCacao,
  revokePolicyRootV3,
  signCompactUcanAuthorization
} from "@tinycloud/sdk-core";
import { extractSiweExpiration, InvalidRestoredSessionError, ManifestValidationError } from "@tinycloud/node-sdk";
function requiredKvAction(meta) {
  if (meta === null || typeof meta !== "object" || !("requiredAction" in meta)) return void 0;
  const action = meta.requiredAction;
  return action === "tinycloud.kv/put" || action === "tinycloud.kv/get" || action === "tinycloud.kv/list" ? action : void 0;
}
function throwKvUploadFailure(error) {
  const rejection = storageRejection(error);
  if (rejection) throw new SharePublishAuthorityError({ kind: "storage-full", ...rejection });
  throw new SharePublishAuthorityError({ kind: "upload-failed" });
}
async function removeOverLimitShare(input) {
  const remaining = [];
  let rootsRevoked = true;
  for (const [rootCid, targetRole] of [[input.written.enforcementRootCid, "policy-enforcement"], [input.written.policyRootCid, "policy-authority"]]) {
    try {
      await input.revokeRoot({ ...input.owner, rootCid, targetRole });
    } catch {
      rootsRevoked = false;
      remaining.push(`the ${targetRole} root ${rootCid} could not be revoked`);
    }
  }
  if (rootsRevoked) remaining.push("a policy record stays on your node with both of its roots revoked, so it admits no one");
  remaining.push("your node's location record stays in the TinyCloud registry, shared by all your shares");
  if (input.content.kind === "artifact") {
    remaining.push(`artifact ${input.content.id} version ${input.content.version} stays in your space, because artifact versions are write-once`);
  } else {
    try {
      await input.content.remove();
    } catch {
      remaining.push(`the uploaded encrypted file ${input.content.path} could not be deleted`);
    }
  }
  return remaining;
}
var NAMED_KEY_PATH_MESSAGE = "Manifest validation failed: named keys go in manifest.keys";
function sessionHoldsEncryptionDecrypt(node, networkId) {
  try {
    return node.hasRuntimePermissions([{ service: "tinycloud.encryption", path: networkId, actions: ["tinycloud.encryption/decrypt"] }]);
  } catch (error) {
    if (!(error instanceof ManifestValidationError) || error.message !== NAMED_KEY_PATH_MESSAGE || node.getRuntimePermissionDelegations === void 0) throw error;
    const now = Date.now();
    return node.getRuntimePermissionDelegations().some((delegation) => delegation.expiry.getTime() > now && (delegation.resources ?? []).some((resource) => resource.service === "encryption" && resource.path === networkId && resource.actions.includes("tinycloud.encryption/decrypt")));
  }
}
var DEFAULT_SHARE_ORIGIN = "https://share.tinycloud.xyz";
var MIN_DOMAIN_DELIVERY_VERSION = "1.17.3";
function supportsDomainDelivery(version) {
  if (typeof version !== "string") return false;
  const normalized = version.trim();
  if (normalized.length > 128) return false;
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(normalized);
  if (match === null) return false;
  if (match[4] !== void 0 && /(?:^|\.)0[0-9]+(?:\.|$)/.test(match[4])) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) return false;
  if (major !== 1) return major > 1;
  if (minor !== 17) return minor > 17;
  if (patch !== 3) return patch > 3;
  return match[4] === void 0;
}
function displayedNodeVersion(version) {
  if (typeof version !== "string") return "(unrecognized)";
  const trimmed = version.trim();
  return /^[A-Za-z0-9.+_-]{1,64}$/.test(trimmed) ? trimmed : "(unrecognized)";
}
var URI_SAFE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
function safeStorageFilename(filename) {
  if (URI_SAFE_FILENAME.test(filename) && !filename.includes("..")) return filename;
  const dot = filename.lastIndexOf(".");
  const extension = dot >= 0 && /^[A-Za-z0-9]{1,16}$/.test(filename.slice(dot + 1)) ? filename.slice(dot + 1) : "";
  const stem = (extension === "" ? filename : filename.slice(0, dot)).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(extension === "" ? /[^A-Za-z0-9_-]+/g : /[^A-Za-z0-9._-]+/g, "-").replace(/\.{2,}/g, ".").replace(/-{2,}/g, "-").slice(0, 100).replace(/^[^A-Za-z0-9]+|[-.]+$/g, "");
  return `${stem === "" ? "share" : stem}${extension === "" ? "" : `.${extension}`}`;
}
function scopeDeniedFromArtifactError(error, capability, authority) {
  const cause = error instanceof ArtifactError ? error.cause : void 0;
  const code4 = typeof cause === "object" && cause !== null && "code" in cause ? cause.code : void 0;
  if (code4 !== "AUTH_UNAUTHORIZED" && code4 !== "PERMISSION_DENIED") return void 0;
  const meta = typeof cause === "object" && cause !== null && "meta" in cause ? cause.meta : void 0;
  const requiredAction = requiredKvAction(meta);
  return new SharePublishAuthorityError({
    kind: "scope-denied",
    capability,
    ...requiredAction === void 0 ? {} : { requiredAction },
    localKey: authority.localKey,
    profileName: authority.profileName
  });
}
async function storeArtifactVersion(kv, version, authority) {
  try {
    return await publishArtifactVersion(kvArtifactStore(kv), version);
  } catch (error) {
    throw scopeDeniedFromArtifactError(error, "KV upload", authority) ?? artifactSpaceNotReady(error);
  }
}
var ShareAuthorityError = class extends Error {
  code;
  constructor(code4, message) {
    super(message);
    this.name = "ShareAuthorityError";
    this.code = code4;
  }
};
function createEncryptedSessionHistory() {
  const records = /* @__PURE__ */ new Map();
  let operation = Promise.resolve();
  const serial = (action) => {
    const next = operation.then(action, action);
    operation = next.then(() => void 0, () => void 0);
    return next;
  };
  let keyPromise;
  const key = async () => keyPromise ??= crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const encode5 = async (record) => {
    const secret = new TextEncoder().encode(JSON.stringify(record));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), secret));
    const value = new Uint8Array(iv.length + encrypted.length);
    value.set(iv);
    value.set(encrypted, iv.length);
    return value;
  };
  const decode9 = async (value) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: value.slice(0, 12) }, await key(), value.slice(12))));
  return {
    async put(record) {
      return serial(async () => {
        records.set(record.shareId, await encode5(record));
      });
    },
    async update(shareId, change) {
      return serial(async () => {
        const value = records.get(shareId);
        if (value === void 0) return void 0;
        const updated = await change(await decode9(value));
        records.set(shareId, await encode5(updated));
        return updated;
      });
    },
    async list() {
      return serial(() => Promise.all([...records.values()].map(decode9)));
    },
    async get(shareId) {
      return serial(async () => {
        const value = records.get(shareId);
        return value === void 0 ? void 0 : decode9(value);
      });
    },
    async delete(shareId) {
      return serial(async () => {
        records.delete(shareId);
      });
    }
  };
}
var SHARE_HISTORY_FILE = "share-history-v2.json";
var SHARE_HISTORY_LEGACY_FILE = "share-history-v1.bin";
var PRIVATE_HISTORY_MODE = 384;
async function signShareHistoryBytes(bytes, profile) {
  const context = await ProfileManager.resolveContext({ profile });
  if (context.profile !== profile) throw new ShareHistoryRetryError(profile);
  const { ensureAuthenticated } = await import("./sdk-SQO7V53V.js");
  const signer = await ensureAuthenticated(context);
  return signer.signSessionBytes(bytes);
}
function createEncryptedProfileHistory(profileName, sessionSigner) {
  const HISTORY_VERSION = 2;
  const identityChanged = new Error("share history profile or key changed");
  const saltChanged = new Error("share history salt changed");
  let operation = Promise.resolve();
  const observedProfiles = /* @__PURE__ */ new Set();
  let preparedKeys;
  let preparedKey;
  const path = async (profile) => join(await ProfileManager.getCacheDir(profile), SHARE_HISTORY_FILE);
  const legacyPath = async (profile) => join(await ProfileManager.getCacheDir(profile), SHARE_HISTORY_LEGACY_FILE);
  const b64 = (value) => Buffer.from(value).toString("base64url");
  const unb64 = (value) => {
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new ShareHistoryUnreadableError();
    const bytes = new Uint8Array(Buffer.from(value, "base64url"));
    if (b64(bytes) !== value) throw new ShareHistoryUnreadableError();
    return bytes;
  };
  const isStoredRecord = (value) => typeof value === "object" && value !== null && "shareId" in value && typeof value.shareId === "string";
  const identity = async (profile) => {
    const config = await ProfileManager.getProfile(profile);
    const localKey = typeof config.privateKey === "string" && config.privateKey.length > 0;
    const [key, session] = localKey ? [null, null] : await Promise.all([ProfileManager.getKey(profile), ProfileManager.getSession(profile)]);
    const sessionJwk = session !== null && "jwk" in session ? session.jwk : void 0;
    const signerJwk = sessionJwk !== null && typeof sessionJwk === "object" && "d" in sessionJwk && typeof sessionJwk.d === "string" && sessionJwk.d.length > 0 ? sessionJwk : key;
    const method = session !== null && "verificationMethod" in session ? session.verificationMethod ?? config.did : config.did;
    const fingerprint = createHash("sha256").update(JSON.stringify(localKey ? ["local", config.privateKey] : ["openkey", sessionJwk, signerJwk, method])).digest("hex");
    return { config, fingerprint };
  };
  const prepareKeys = async (profile, snapshot) => {
    if (preparedKeys?.profile === profile && preparedKeys.identity === snapshot.fingerprint) return preparedKeys;
    let secret;
    if (typeof snapshot.config.privateKey === "string" && snapshot.config.privateKey.length > 0) {
      secret = new TextEncoder().encode(snapshot.config.privateKey);
    } else {
      if (sessionSigner === void 0) throw new Error("share history requires an initialized profile");
      secret = await sessionSigner(new TextEncoder().encode("xyz.tinycloud.share/history-key/v1"), profile);
    }
    if ((await identity(profile)).fingerprint !== snapshot.fingerprint) throw identityChanged;
    const material = await crypto.subtle.importKey("raw", secret, "PBKDF2", false, ["deriveKey"]);
    const digest = await crypto.subtle.digest("SHA-256", secret);
    const legacyKey = await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["decrypt"]);
    return preparedKeys = { profile, identity: snapshot.fingerprint, material, legacyKey };
  };
  const readIfPresent = async (file) => {
    try {
      return await readFile(file);
    } catch (error) {
      if (error.code === "ENOENT") return void 0;
      throw new ShareHistoryReadError();
    }
  };
  const parseEnvelope = (text) => {
    let envelope;
    try {
      envelope = JSON.parse(text);
    } catch {
      throw new ShareHistoryUnreadableError();
    }
    if (typeof envelope !== "object" || envelope === null || envelope.version !== HISTORY_VERSION) throw new ShareHistoryUnreadableError();
    return envelope;
  };
  const decryptRecords = async (key, iv, ciphertext) => {
    try {
      const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
      const values = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      return Array.isArray(values) ? values.filter(isStoredRecord) : [];
    } catch {
      throw new ShareHistoryUnreadableError();
    }
  };
  const preparedSalt = async (profile) => {
    const file = await readIfPresent(await path(profile));
    if (file === void 0) return crypto.getRandomValues(new Uint8Array(16));
    const salt = unb64(parseEnvelope(file.toString("utf8")).kdfSalt);
    if (salt.length < 16) throw new ShareHistoryUnreadableError();
    return salt;
  };
  const read4 = async (profile, ready) => {
    const file = await readIfPresent(await path(profile));
    if (file === void 0) {
      const legacy = await readIfPresent(await legacyPath(profile));
      if (legacy === void 0 || legacy.length <= 12) return [];
      return decryptRecords(ready.legacyKey, new Uint8Array(legacy.subarray(0, 12)), new Uint8Array(legacy.subarray(12)));
    }
    const envelope = parseEnvelope(file.toString("utf8"));
    if (envelope.kdfSalt !== b64(ready.salt)) throw saltChanged;
    const iv = unb64(envelope.iv);
    const ciphertext = unb64(envelope.ciphertext);
    if (iv.length !== 12 || ciphertext.length <= 16) throw new ShareHistoryUnreadableError();
    return decryptRecords(ready.key, iv, ciphertext);
  };
  const write = async (profile, values, ready) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = new TextEncoder().encode(JSON.stringify(values));
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, ready.key, bytes));
    await writeJsonAtomic(await path(profile), { version: HISTORY_VERSION, kdfSalt: b64(ready.salt), iv: b64(iv), ciphertext: b64(encrypted) });
  };
  const serial = (action) => {
    const next = operation.then(action, action);
    operation = next.then(() => void 0, () => void 0);
    return next;
  };
  const locked = (action, writing = false) => serial(async () => {
    const profile = await profileName();
    let warned = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const snapshot = await identity(profile);
        observedProfiles.add(profile);
        const keys = await prepareKeys(profile, snapshot);
        const salt = await preparedSalt(profile);
        const saltId = b64(salt);
        const key = preparedKey?.profile === profile && preparedKey.identity === snapshot.fingerprint && preparedKey.salt === saltId ? preparedKey.key : await crypto.subtle.deriveKey(
          { name: "PBKDF2", salt, iterations: 1e5, hash: "SHA-256" },
          keys.material,
          { name: "AES-GCM", length: 256 },
          false,
          ["encrypt", "decrypt"]
        );
        preparedKey = { profile, identity: snapshot.fingerprint, salt: saltId, key };
        const warning = writing ? setTimeout(() => {
          if (!warned) {
            warned = true;
            process.stderr.write(`Waiting for profile lock for ${JSON.stringify(profile)} before updating sender history.
`);
          }
        }, 2e3) : void 0;
        warning?.unref();
        try {
          return await ProfileManager.withLock(profile, async () => {
            clearTimeout(warning);
            if ((await identity(profile)).fingerprint !== snapshot.fingerprint) throw identityChanged;
            return action(profile, { salt, key, legacyKey: keys.legacyKey });
          }, writing ? { timeoutMs: PROFILE_COMMIT_LOCK_TIMEOUT_MS } : void 0);
        } finally {
          clearTimeout(warning);
        }
      } catch (error) {
        if (error === saltChanged || error === identityChanged) continue;
        if (observedProfiles.has(profile) && typeof error === "object" && error !== null && "code" in error && error.code === "PROFILE_NOT_FOUND") {
          throw new ShareHistoryRetryError(profile);
        }
        throw error;
      }
    }
    throw new ShareHistoryRetryError(profile);
  });
  const firstPresentHistoryFile = async (profile) => {
    for (const file of [await path(profile), await legacyPath(profile)]) {
      const bytes = await readIfPresent(file);
      if (bytes !== void 0) return { file, bytes };
    }
    return void 0;
  };
  const readableWithCurrentKey = async (profile) => {
    const snapshot = await identity(profile);
    const keys = await prepareKeys(profile, snapshot);
    try {
      const salt = await preparedSalt(profile);
      const key = await crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations: 1e5, hash: "SHA-256" },
        keys.material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
      );
      await read4(profile, { salt, key, legacyKey: keys.legacyKey });
      return true;
    } catch (error) {
      if (error instanceof ShareHistoryUnreadableError) return false;
      throw error;
    }
  };
  const quarantineUnreadable = () => serial(async () => {
    const profile = await profileName();
    const found = await firstPresentHistoryFile(profile);
    if (found === void 0) return null;
    let readable;
    try {
      readable = await readableWithCurrentKey(profile);
    } catch (error) {
      if (error === identityChanged || error === saltChanged) throw new ShareHistoryRetryError(profile);
      throw error;
    }
    if (readable) return null;
    return ProfileManager.withLock(profile, async () => {
      const current = await readIfPresent(found.file);
      if (current === void 0) return null;
      if (!current.equals(found.bytes)) throw new ShareHistoryRetryError(profile);
      const target = `${found.file}.unreadable-${(/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-")}`;
      await link(found.file, target);
      await chmod(target, PRIVATE_HISTORY_MODE);
      await unlink(found.file);
      const directory = await open2(dirname(found.file), "r");
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
      return target;
    });
  });
  return {
    async put(record) {
      return locked(async (profile, ready) => {
        const values = await read4(profile, ready);
        const index = values.findIndex((value) => value.shareId === record.shareId);
        if (index >= 0) values[index] = record;
        else values.push(record);
        await write(profile, values, ready);
      }, true);
    },
    async update(shareId, change) {
      return locked(async (profile, ready) => {
        const values = await read4(profile, ready);
        const index = values.findIndex((record) => record.shareId === shareId);
        if (index < 0) return void 0;
        const updated = await change(values[index]);
        values[index] = updated;
        await write(profile, values, ready);
        return updated;
      }, true);
    },
    async list() {
      return locked((profile, ready) => read4(profile, ready));
    },
    async get(shareId) {
      return locked(async (profile, ready) => (await read4(profile, ready)).find((record) => record.shareId === shareId));
    },
    async delete(shareId) {
      return locked(async (profile, ready) => {
        await write(profile, (await read4(profile, ready)).filter((record) => record.shareId !== shareId), ready);
      }, true);
    },
    quarantineUnreadable
  };
}
async function profileHistoryFileExists(profileName) {
  const directory = await ProfileManager.getCacheDir(profileName);
  for (const file of [join(directory, SHARE_HISTORY_FILE), join(directory, SHARE_HISTORY_LEGACY_FILE)]) {
    try {
      await stat(file);
      return true;
    } catch (error) {
      if (error.code !== "ENOENT") throw new ShareHistoryReadError();
    }
  }
  return false;
}
function quarantineUnreadableProfileHistory(profileName) {
  return createEncryptedProfileHistory(async () => profileName, signShareHistoryBytes).quarantineUnreadable();
}
function createShareAuthorityAdapters(input = {}) {
  const origin = input.origin ?? DEFAULT_SHARE_ORIGIN;
  const fetchFn = input.fetchFn ?? globalThis.fetch;
  let selectedProfile;
  const profileName = () => selectedProfile ??= input.profileName?.() ?? selectedProfileName();
  const canonicalOrigin2 = (value, label) => {
    if (typeof value !== "string") throw new Error(`share ${label} is unavailable`);
    const parsed = new URL(value);
    const loopback = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
    if (parsed.protocol !== "https:" && !(loopback && parsed.protocol === "http:") || parsed.origin !== value) throw new Error(`share ${label} is invalid`);
    return value;
  };
  let configPromise;
  const publicConfig = async () => configPromise ??= (async () => {
    let response;
    try {
      response = await fetchFn(`${origin}/.well-known/tinycloud-share/config.json`, {
        headers: { accept: "application/json" },
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(1e4)
      });
    } catch (error) {
      throw new SharePublishAuthorityError({ kind: "share-service-unavailable", origin }, { cause: error });
    }
    if (!response.ok) throw new SharePublishAuthorityError({ kind: "share-service-unavailable", origin });
    const value = await response.json();
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("share public config is invalid");
    const object3 = value;
    if (object3.version !== "tinycloud.share/config-v2") throw new Error("share public config version is unsupported");
    return {
      shareOrigin: canonicalOrigin2(object3.shareOrigin, "origin"),
      registryOrigin: canonicalOrigin2(object3.registryOrigin, "registry origin"),
      credentialsOrigin: canonicalOrigin2(input.credentialsOrigin ?? object3.credentialsOrigin, "credentials origin")
    };
  })();
  let nodePromise;
  let activeProfileName;
  const authenticatedNode = async () => nodePromise ??= (async () => {
    const profile = await profileName();
    activeProfileName = profile;
    const context = await ProfileManager.resolveContext({ profile, ...input.nodeOrigin === void 0 ? {} : { host: input.nodeOrigin } });
    const { ensureAuthenticated } = await import("./sdk-SQO7V53V.js");
    try {
      return await ensureAuthenticated(context);
    } catch (error) {
      const profileConfig = await ProfileManager.getProfile(profile).catch(() => void 0);
      const code4 = typeof error === "object" && error !== null && "code" in error ? error.code : void 0;
      if (error instanceof InvalidRestoredSessionError || code4 === "AUTH_EXPIRED" || isSessionExpiredError(error)) {
        throw new SharePublishAuthorityError({
          kind: "owner-space-unresolved",
          localKey: profileConfig?.authMethod === "local",
          profileName: profile
        });
      }
      throw error;
    }
  })();
  const assertDomainDeliveryForOrigin = async (nodeOrigin, operation) => {
    let response;
    try {
      response = await fetchFn(`${nodeOrigin}/info`, { signal: AbortSignal.timeout(5e3) });
    } catch {
      throw new SharePublishAuthorityError({ kind: "node-info-unavailable" });
    }
    if (!response.ok) throw new SharePublishAuthorityError({ kind: "node-info-unavailable" });
    let body;
    try {
      body = await response.text();
    } catch {
      throw new SharePublishAuthorityError({ kind: "node-info-unavailable" });
    }
    let info;
    try {
      info = JSON.parse(body);
    } catch {
      info = void 0;
    }
    const version = typeof info === "object" && info !== null && "version" in info ? info.version : void 0;
    if (!supportsDomainDelivery(version)) {
      throw new SharePublishAuthorityError({
        kind: "invalid-request",
        reason: `domain notifications require tinycloud-node ${MIN_DOMAIN_DELIVERY_VERSION} or later; node reports version ${displayedNodeVersion(version)}. Upgrade the node before inviting; ${operation === "publish" ? "nothing was shared and no invitation was sent" : "no invitation was sent"}`
      });
    }
  };
  const assertDomainDelivery = async () => {
    const node = await authenticatedNode();
    await assertDomainDeliveryForOrigin((await node.activeNodeIdentity()).origin, "notify");
  };
  const revokeRoot = input.revokePolicyRoot ?? (async (request) => {
    const node = await authenticatedNode();
    const activeNode = await node.activeNodeIdentity();
    if (request.nodeOrigin !== activeNode.origin || request.nodeAudience !== activeNode.nodeDid || request.ownerDid !== node.credentialHolderDid) {
      throw new Error("share Policy/v3 revocation is not bound to the active owner node");
    }
    try {
      await revokePolicyRootV3({
        nodeOrigin: activeNode.origin,
        rootCid: request.rootCid,
        targetRole: request.targetRole,
        ownerDid: node.credentialHolderDid,
        issuerDid: node.credentialHolderDid,
        nodeAudience: activeNode.nodeDid,
        reason: "share revoked",
        sign: (digest) => node.signSessionBytes(digest),
        spaceId: node.spaceId,
        resourceTransport: node.resourceTransport
      });
    } catch (error) {
      if (!(error instanceof Error && "status" in error && error.status === 409 && error.message.endsWith(" - root-revocation-irreversible"))) throw error;
    }
  });
  const targetAdapter = { async publish(targetInput) {
    if (input.publishTarget !== void 0) return input.publishTarget(targetInput);
    const refusedKind = { emailDomain: "domain", recipientDid: "did" }[targetInput.target.kind];
    if (refusedKind !== void 0) throw new CLIError("UNAVAILABLE", `${refusedKind}-addressed shares are not available in this release; nothing was shared`, 4);
    const node = await authenticatedNode();
    const session = node.restorableSession;
    const ownerSpaceId = session?.spaceId;
    const localKey = !node.isSessionOnly;
    let sessionExpiresAt;
    try {
      sessionExpiresAt = node.isSessionOnly && session?.siwe ? extractSiweExpiration(session.siwe) : void 0;
    } catch {
      throw new SharePublishAuthorityError({ kind: "owner-space-unresolved", localKey, profileName: activeProfileName });
    }
    if (ownerSpaceId === void 0 || node.isSessionOnly && (!session?.siwe || !session.signature || sessionExpiresAt === void 0)) {
      throw new SharePublishAuthorityError({ kind: "owner-space-unresolved", localKey, profileName: activeProfileName });
    }
    if (node.isSessionOnly && sessionExpiresAt !== void 0) {
      const roundedSessionExpiry = new Date(Math.floor(sessionExpiresAt.getTime() / 1e3) * 1e3);
      if (roundedSessionExpiry.getTime() <= Date.now() + 6e4) {
        throw new SharePublishAuthorityError({
          kind: "lifetime-exceeds-session",
          sessionExpiresAt,
          reason: "session-too-close",
          localKey,
          profileName: activeProfileName
        });
      }
    }
    const expiryClamped = node.isSessionOnly && sessionExpiresAt !== void 0 && targetInput.expiresAt > sessionExpiresAt;
    if (expiryClamped && targetInput.expiryWasExplicit) {
      throw new SharePublishAuthorityError({
        kind: "lifetime-exceeds-session",
        sessionExpiresAt,
        reason: "beyond-session",
        localKey,
        profileName: activeProfileName
      });
    }
    const effectiveExpiry = expiryClamped ? sessionExpiresAt : targetInput.expiresAt;
    let expiresAt = new Date(Math.floor(effectiveExpiry.getTime() / 1e3) * 1e3);
    if (expiresAt.getTime() <= Date.now() + 6e4) {
      throw new SharePublishAuthorityError({
        kind: "lifetime-exceeds-session",
        sessionExpiresAt: sessionExpiresAt ?? expiresAt,
        reason: node.isSessionOnly && expiryClamped && !targetInput.expiryWasExplicit ? "session-too-close" : "below-minimum",
        localKey,
        profileName: activeProfileName
      });
    }
    let emailCredential;
    if (targetInput.target.kind === "email") {
      if (targetInput.credentialDescriptor === void 0 && targetInput.issuerDid === void 0 && targetInput.issuerKid === void 0) {
        try {
          const descriptor = await emailProofDescriptor(targetInput.target.address, { fetch: fetchFn });
          emailCredential = { descriptor, issuerDid: descriptor.issuer.did, issuerKid: descriptor.issuer.kid };
        } catch (error) {
          const mismatch = error instanceof EmailProofError && error.code === "PROFILE_UNAVAILABLE";
          throw new SharePublishAuthorityError({ kind: "email-issuer-unavailable", reason: mismatch ? "mismatch" : "unreachable" }, { cause: error });
        }
      } else if (targetInput.credentialDescriptor === void 0 || targetInput.issuerDid === void 0 || targetInput.issuerKid === void 0) {
        throw new TypeError("email credential descriptor and issuer are required together");
      } else {
        emailCredential = { descriptor: targetInput.credentialDescriptor, issuerDid: targetInput.issuerDid, issuerKid: targetInput.issuerKid };
      }
    }
    const addressedEncryptionNetwork = targetInput.target.kind === "bearer" ? void 0 : targetInput.target.kind === "email" ? node.getDefaultEncryptionNetworkId() : node.getEncryptionNetworkIdForSpace(ownerSpaceId);
    let shareId = crypto.randomUUID().replaceAll("-", "");
    let pathPlan = addressedEncryptionNetwork === void 0 ? void 0 : planPathBoundShare({ shareId, encryptionNetwork: addressedEncryptionNetwork });
    if (pathPlan !== void 0 && node.isSessionOnly && !sessionHoldsEncryptionDecrypt(node, pathPlan.keyResource)) {
      if (input.approveEmailInviteKey === void 0 || targetInput.target.kind !== "email" || activeProfileName === void 0) {
        throw new SharePublishAuthorityError({ kind: "decrypt-not-held" });
      }
      const requestedSeconds = (expiresAt.getTime() - Date.now()) / 1e3;
      if (requestedSeconds > POLICY_ROOT_MAX_LIFETIME_SECONDS2) {
        throw new SharePublishAuthorityError({ kind: "invite-access-too-long", requestedDays: Math.ceil(requestedSeconds / 86400), limitDays: POLICY_ROOT_MAX_LIFETIME_SECONDS2 / 86400 });
      }
      if (targetInput.origin !== (await publicConfig()).shareOrigin) throw new SharePublishAuthorityError({ kind: "origin-mismatch" });
      await node.activeNodeIdentity();
      const approved = await input.approveEmailInviteKey({
        node,
        profile: activeProfileName,
        recipientEmail: targetInput.target.address,
        subjectName: targetInput.filename,
        subjectKind: "file",
        accessExpiresAt: expiresAt,
        // A default clamped to the session's expiry is not the user's duration: a later, longer session must not silently reuse this shorter date.
        ...targetInput.expiresInMs === void 0 || expiryClamped ? {} : { requestedDurationMs: targetInput.expiresInMs },
        contentSha256: (() => {
          const hash = createHash("sha256");
          for (const file2 of targetInput.files !== void 0 && targetInput.files.length > 0 ? targetInput.files : [{ bytes: targetInput.source, filename: targetInput.filename }]) {
            hash.update(file2.filename).update("\0").update(createHash("sha256").update(file2.bytes).digest());
          }
          return hash.digest("hex");
        })()
      });
      if (approved.accessExpiresAt !== expiresAt.toISOString()) {
        const approvedExpiry = new Date(approved.accessExpiresAt);
        if (!approved.resumed || !(approvedExpiry.getTime() < expiresAt.getTime()) || approvedExpiry.getTime() <= Date.now() + 6e4) {
          throw new SharePublishAuthorityError({ kind: "invalid-request", reason: "the approval's access date is not this share's expiry; nothing was published" });
        }
        expiresAt = approvedExpiry;
      }
      shareId = approved.shareId;
      pathPlan = planPathBoundShare({ shareId, encryptionNetwork: addressedEncryptionNetwork });
    }
    const config = await publicConfig();
    if (targetInput.origin !== config.shareOrigin) throw new SharePublishAuthorityError({ kind: "origin-mismatch" });
    const activeNode = await node.activeNodeIdentity();
    if (targetInput.notify === true && targetInput.target.kind === "emailDomain") {
      await assertDomainDeliveryForOrigin(activeNode.origin, "publish");
    }
    const files = targetInput.files === void 0 || targetInput.files.length === 0 ? [{ bytes: targetInput.source, filename: targetInput.filename, mediaType: targetInput.mediaType }] : targetInput.files;
    const resourceKind = targetInput.resourceKind ?? "exact";
    if (targetInput.target.kind === "bearer") {
      if (resourceKind !== "exact" || files.length !== 1) throw new Error("native bearer publication requires one exact source file");
      const file2 = files[0];
      const storageName2 = safeStorageFilename(targetInput.filename);
      const artifact2 = targetInput.artifact;
      let resourcePath2 = artifact2 === void 0 ? `xyz.tinycloud.share/shares/${shareId}/${storageName2}` : artifactVersionFilePath(artifact2.id, 1, storageName2);
      if (node.isSessionOnly) {
        const authority = node.sharing.preflightGenerate({ path: resourcePath2, actions: ["tinycloud.kv/get"], expiry: expiresAt });
        if (authority === "caveated") {
          throw new SharePublishAuthorityError({ kind: "caveated-session", profileName: activeProfileName });
        }
        if (authority === "not-covered") {
          throw new SharePublishAuthorityError({ kind: "scope-denied", capability: "sharing delegation", localKey, profileName: activeProfileName });
        }
      }
      let artifactVersion2;
      if (artifact2 !== void 0) {
        artifactVersion2 = await storeArtifactVersion(node.kvForSpace(ownerSpaceId), {
          artifactId: artifact2.id,
          files: [{ filename: storageName2, bytes: file2.bytes, contentType: targetInput.mediaType ?? file2.mediaType ?? "application/octet-stream" }],
          ...artifact2.note === void 0 ? {} : { note: artifact2.note }
        }, { localKey, profileName: activeProfileName });
        resourcePath2 = artifactVersionFilePath(artifact2.id, artifactVersion2.version, storageName2);
      } else {
        const written = await node.kvForSpace(ownerSpaceId).put(resourcePath2, file2.bytes.slice(), {
          contentType: targetInput.mediaType ?? file2.mediaType ?? "application/octet-stream"
        });
        failIfSpaceNotReady(written);
        if (!written.ok) {
          const code4 = typeof written.error === "object" && written.error !== null && "code" in written.error ? written.error.code : void 0;
          if (code4 === "AUTH_UNAUTHORIZED" || code4 === "PERMISSION_DENIED") {
            const requiredAction = requiredKvAction(written.error.meta);
            throw new SharePublishAuthorityError({
              kind: "scope-denied",
              capability: "KV upload",
              ...requiredAction === void 0 ? {} : { requiredAction },
              localKey,
              profileName: activeProfileName
            });
          }
          throwKvUploadFailure(written.error);
        }
      }
      let native;
      try {
        native = await createNativeShare(node.sharing, {
          path: resourcePath2,
          expiresAt,
          viewerOrigin: config.shareOrigin
        });
      } catch (error) {
        const code4 = typeof error === "object" && error !== null && "code" in error ? error.code : void 0;
        if (code4 === "AUTH_UNAUTHORIZED" || code4 === "PERMISSION_DENIED") {
          throw new SharePublishAuthorityError({
            kind: "scope-denied",
            capability: "sharing delegation",
            localKey,
            profileName: activeProfileName
          });
        }
        throw error;
      }
      if (native.spaceId !== ownerSpaceId) throw new Error("native bearer delegation authority does not match the authenticated owner space");
      const result = {
        protocol: "tinycloud-share",
        version: SHARE_PUBLISH_RESULT_VERSION,
        url: native.url,
        link: { kind: "native", cid: native.delegationCid },
        metadata: {
          protocol: "tinycloud-share",
          version: 1,
          shareId: native.delegationCid,
          origin: config.shareOrigin,
          target: { kind: "bearer", origin: activeNode.origin, nodeAudience: activeNode.nodeDid, spaceId: native.spaceId },
          resource: { kind: "exact", path: resourcePath2 },
          actions: ["read"],
          ...expiryClamped ? { expiryClamped: true } : {},
          expiresAt: native.expiresAt.toISOString(),
          display: { filename: targetInput.filename },
          recipientMatcher: { kind: "bearer" },
          enforcementDelegationCid: native.delegationCid,
          ...artifact2 !== void 0 && artifactVersion2 !== void 0 ? { artifact: { id: artifact2.id, version: artifactVersion2.version, mode: "pinned" } } : {}
        }
      };
      Object.defineProperty(result, "toJSON", { enumerable: false, value: () => redactPublishedShare(result) });
      Object.defineProperty(result, "url", { enumerable: false, value: native.url });
      return result;
    }
    if (resourceKind !== "exact" || files.length !== 1) throw new Error("addressed publication requires a single exact source file");
    const file = files[0];
    const storageName = safeStorageFilename(targetInput.filename);
    const artifact = targetInput.artifact;
    let resourcePath = artifact === void 0 ? `shares/${shareId}/${storageName}` : artifactVersionFilePath(artifact.id, 1, storageName);
    const byteLength = file.bytes.byteLength;
    if (!Number.isSafeInteger(byteLength) || byteLength > 100 * 1024 * 1024) throw new Error("addressed publication exceeds the combined byte limit");
    const mediaType = targetInput.mediaType ?? file.mediaType ?? "application/octet-stream";
    const actions = targetInput.actions === void 0 || targetInput.actions.length === 0 ? ["read"] : targetInput.actions;
    const policyActions = [...new Set(actions.flatMap((action) => action === "read" ? ["tinycloud.kv/get", "tinycloud.kv/metadata"] : action === "list" ? ["tinycloud.kv/list"] : ["tinycloud.kv/put"]))];
    if (artifact !== void 0 && policyActions.includes("tinycloud.kv/put")) {
      throw new SharePublishAuthorityError({ kind: "invalid-request", reason: "a pinned artifact share cannot grant edit" });
    }
    let prepared;
    try {
      prepared = prepareAddressedShare({ target: targetInput.target, actions, policyActions, filename: targetInput.filename });
    } catch (error) {
      throw new SharePublishAuthorityError({ kind: "invalid-request", reason: error instanceof TypeError ? error.message : "addressed share request is invalid" });
    }
    const deliveryEmail = prepared.target.kind === "email" && isEnvelopeDeliveryEmail(prepared.target.address) ? prepared.target.address : void 0;
    await assertAddressedShareFits({
      shareId,
      ownerDid: node.credentialHolderDid,
      nodeOrigin: activeNode.origin,
      nodeAudience: activeNode.nodeDid,
      enforcerDid: activeNode.nodeDid,
      spaceId: ownerSpaceId,
      target: prepared.target,
      resource: { kind: resourceKind },
      storage: artifact === void 0 ? { path: resourcePath } : { artifactId: artifact.id, storageName },
      encryptionNetwork: addressedEncryptionNetwork,
      actions,
      policyActions,
      ...deliveryEmail === void 0 ? {} : { deliveryEmail },
      filename: targetInput.filename,
      mediaType,
      byteLength,
      expiresAt
    });
    try {
      await node.publishActiveNodeLocation(config.registryOrigin, fetchFn);
    } catch (error) {
      const rejected = error instanceof LocationRecordValidationError || error instanceof LocationRegistryHttpError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;
      throw new SharePublishAuthorityError({ kind: rejected ? "registry-rejected" : "registry-unavailable" });
    }
    const pathPlanForShare = pathPlan;
    const encrypted = await encryptAddressedShareContent({
      plan: pathPlanForShare,
      keys: node.keys,
      plaintext: file.bytes,
      metadata: { contentType: mediaType }
    });
    const storedBytes = encrypted.storedBytes;
    let artifactVersion;
    if (artifact !== void 0) {
      artifactVersion = await storeArtifactVersion(node.kvForSpace(ownerSpaceId), {
        artifactId: artifact.id,
        files: [{ filename: storageName, bytes: storedBytes, contentType: "application/vnd.tinycloud.encrypted-envelope+json" }],
        ...artifact.note === void 0 ? {} : { note: artifact.note }
      }, { localKey, profileName: activeProfileName });
      resourcePath = artifactVersionFilePath(artifact.id, artifactVersion.version, storageName);
    } else {
      const stored = await node.kvForSpace(ownerSpaceId).put(resourcePath, storedBytes, { contentType: "application/vnd.tinycloud.encrypted-envelope+json" });
      failIfSpaceNotReady(stored);
      if (!stored.ok) {
        const code4 = typeof stored.error === "object" && stored.error !== null && "code" in stored.error ? stored.error.code : void 0;
        if (code4 === "AUTH_UNAUTHORIZED" || code4 === "PERMISSION_DENIED") {
          const requiredAction = requiredKvAction(stored.error.meta);
          throw new SharePublishAuthorityError({
            kind: "scope-denied",
            capability: "KV upload",
            ...requiredAction === void 0 ? {} : { requiredAction },
            localKey,
            profileName: activeProfileName
          });
        }
        throwKvUploadFailure(stored.error);
      }
    }
    const contentSource = bindPathBoundContentSource({
      plan: pathPlanForShare,
      envelope: encrypted.envelope,
      storedBytes,
      kvResource: `${ownerSpaceId}/kv/${resourcePath}`,
      selector: resourceKind
    });
    const addressedOptions = {
      shareId,
      shareOrigin: config.shareOrigin,
      nodeOrigin: activeNode.origin,
      nodeAudience: activeNode.nodeDid,
      enforcerDid: activeNode.nodeDid,
      spaceId: ownerSpaceId,
      target: prepared.target,
      resource: { kind: resourceKind, path: resourcePath },
      actions,
      policyActions,
      contentSource,
      // The owner-signed pin: artifact id, version, manifest digest and the digest of the stored ciphertext this share reads.
      ...artifactVersion === void 0 ? {} : { artifactPin: buildArtifactPin(artifactVersion, storageName) },
      ...prepared.credentialRequirement === void 0 ? {} : { credentialRequirement: prepared.credentialRequirement },
      // tinycloud-node 1.17.2 signs a delivery receipt only for the envelope's
      // own signed delivery address (1.17.3 accepts it and no longer requires
      // it), so an exact-email share pins its canonical mailbox for `--notify`
      // and `tc share notify`. A mailbox the envelope's `deliveryEmail` rule
      // rejects (deployed viewers validate with it) is published unpinned.
      ...deliveryEmail === void 0 ? {} : { deliveryEmail },
      filename: targetInput.filename,
      mediaType,
      byteLength,
      expiresAt,
      // App-neutral owner authority: the Node SDK owns every Policy/v3
      // transport hop, so the CLI supplies only owner signing material.
      authority: {
        ownerDid: node.credentialHolderDid,
        createOwnerRoot: (request) => node.createUnifiedOwnerRoot(request),
        sign: (bytes) => node.signSessionBytes(bytes),
        registerPolicy: (request) => node.registerPolicy(request)
      }
    };
    let published;
    try {
      published = prepared.target.kind === "email" ? await publishEmailShareV3({
        ...addressedOptions,
        target: prepared.target,
        credentialDescriptor: emailCredential.descriptor,
        issuerDid: emailCredential.issuerDid,
        issuerKid: emailCredential.issuerKid
      }) : await publishAddressedShare(addressedOptions);
    } catch (error) {
      if (!(error instanceof AddressedShareOverLimitError)) throw error;
      const remaining = await removeOverLimitShare({
        written: error.written,
        revokeRoot,
        owner: { ownerDid: node.credentialHolderDid, nodeOrigin: activeNode.origin, nodeAudience: activeNode.nodeDid },
        content: artifactVersion === void 0 ? {
          kind: "object",
          path: resourcePath,
          remove: async () => {
            const removed = await node.kvForSpace(ownerSpaceId).delete(resourcePath);
            const code4 = !removed.ok && typeof removed.error === "object" && removed.error !== null && "code" in removed.error ? removed.error.code : void 0;
            if (!removed.ok && code4 !== "KV_NOT_FOUND") throw new Error("uploaded content could not be deleted");
          }
        } : { kind: "artifact", id: artifactVersion.artifactId, version: artifactVersion.version }
      });
      throw new SharePublishAuthorityError({ kind: "over-limit", remaining }, { cause: error });
    }
    if (expiryClamped) Object.defineProperty(published.metadata, "expiryClamped", { value: true, enumerable: true });
    if (artifact !== void 0 && artifactVersion !== void 0) {
      Object.defineProperty(published.metadata, "artifact", { value: { id: artifact.id, version: artifactVersion.version, mode: "pinned" }, enumerable: true });
    }
    return published;
  } };
  const delivery = { deliver: input.deliver ?? (async (request) => {
    const record = request.record;
    if (record === void 0 || record.link === void 0 || record.deliveryMaterial === void 0 || request.idempotencyKey === void 0) throw new Error("share delivery history is incomplete");
    const expiry = shareDeliveryWindowExpiresAt(record);
    if (expiry <= Date.now()) throw new ShareNotifyError("share delivery authorization window has expired", "delivery-window-expired");
    const authorizationExpiresAt = new Date(expiry).toISOString();
    const [config, node] = await Promise.all([publicConfig(), authenticatedNode()]);
    const receipt = await node.authorizeShareDeliveryV3({
      envelope: record.deliveryMaterial.envelope,
      resourcePath: record.resource.path,
      recipientEmail: request.recipient,
      shareUrl: record.link,
      documentName: record.filename ?? "share.md",
      expiresAt: authorizationExpiresAt,
      deliveryAudience: config.credentialsOrigin,
      idempotencyKey: request.idempotencyKey,
      trustedOrigins: [config.shareOrigin]
    });
    await deliverCredentialInvitation({
      credentialsOrigin: config.credentialsOrigin,
      receipt,
      shareUrl: record.link,
      fetchFn,
      signal: request.signal
    });
    return "delivered";
  }) };
  const revocation = {
    // The node authorizes a revocation signed by the delegation's delegator,
    // or by the owner of a space it targets. A bearer link is minted by the
    // session key, or by the owner wallet when it outlives the session, so a
    // proofless session-key revocation covers the first, and a local owner
    // key covers both. Without either key (a session-only profile that signed
    // in again since, for example) the link cannot be revoked here.
    revokeDelegation: input.revokeDelegation ?? (async ({ delegationCid, record }) => {
      const node = await authenticatedNode();
      const activeNode = await node.activeNodeIdentity();
      if (record.target.origin !== activeNode.origin) throw new Error("share delegation revocation is not bound to the active owner node");
      const linkUnavailable = new CLIError("SHARE_LINK_UNAVAILABLE", "this share's stored link could not be verified; nothing was revoked", ExitCode.NOT_FOUND);
      const resource = `${record.target.spaceId}/kv/${record.resource.path}`;
      let sessionIssued;
      try {
        const decoded = node.sharing.decodeLink(parseNativeShareUrl(record.link ?? ""));
        const linkKey = decoded.keyDid.split("#", 1)[0];
        const authorization2 = withoutBearer(decoded.delegation.authHeader ?? "");
        if (authorization2.split(".").length === 3) {
          const signed = parseSignedCompactUcanAttenuation(authorization2, delegationCid);
          if (signed.payload.aud.split("#", 1)[0] !== linkKey || signed.payload.att[resource] === void 0) throw linkUnavailable;
          sessionIssued = signed.payload.iss.split("#", 1)[0] === node.credentialHolderDid;
        } else {
          const signed = await parseSignedSiweCacao(authorization2, delegationCid);
          const owner = /^tinycloud:pkh:(eip155:[1-9]\d*:0x[0-9a-fA-F]{40}):/.exec(record.target.spaceId)?.[1];
          if (owner === void 0 || signed.issuer.toLowerCase() !== `did:pkh:${owner}`.toLowerCase() || signed.audience !== linkKey || signed.attenuation[resource] === void 0) throw linkUnavailable;
          sessionIssued = false;
        }
      } catch {
        throw linkUnavailable;
      }
      if (delegationCid === node.session?.delegationCid) throw linkUnavailable;
      let authorization;
      if (sessionIssued) {
        const now = Math.floor(Date.now() / 1e3);
        authorization = (await signCompactUcanAuthorization({
          issuerDid: node.sessionDid,
          audienceDid: activeNode.nodeDid,
          attenuation: { [`urn:cid:${delegationCid}`]: { "tinycloud.delegation/revoke": [{}] } },
          facts: [{}],
          proofs: [],
          notBefore: now,
          expiresAt: now + 60,
          nonce: `urn:uuid:${crypto.randomUUID()}`,
          sign: (bytes) => node.signSessionBytes(bytes)
        })).authorization;
      } else if (!node.isSessionOnly) {
        authorization = await node.signOwnerRevocation(delegationCid);
      } else {
        throw new CLIError("SHARE_ISSUER_KEY_UNAVAILABLE", "the key that created this share link is not available to this profile; nothing was revoked", ExitCode.PERMISSION_DENIED);
      }
      const response = await fetchFn(`${activeNode.origin}/revoke`, { method: "POST", headers: { Authorization: authorization } });
      const body = await response.text();
      if (response.ok) {
        let receipt;
        try {
          receipt = JSON.parse(body);
        } catch {
          receipt = void 0;
        }
        if (typeof receipt === "object" && receipt !== null && "revoked" in receipt && receipt.revoked === true && "cid" in receipt && receipt.cid === delegationCid) return;
        throw new CLIError(
          "SHARE_REVOKE_UNCONFIRMED",
          `the node answered the share revocation with HTTP ${response.status} but did not confirm it; the link may already be revoked. Check whether it still opens before retrying`,
          ExitCode.ERROR,
          { status: response.status }
        );
      }
      const nodeMessage = body.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 200);
      throw new CLIError(
        "SHARE_REVOKE_REJECTED",
        `the node rejected the share revocation (HTTP ${response.status}${nodeMessage === "" ? "" : `: ${nodeMessage}`}); nothing was revoked`,
        ExitCode.NOT_FOUND,
        { status: response.status }
      );
    }),
    revokePolicyRoot: revokeRoot
  };
  const nativeReader = async (link2) => {
    const { TinyCloudNode } = await import("@tinycloud/node-sdk");
    let sharing = input.nativeSharing;
    if (sharing === void 0) {
      const selectedProfile2 = await profileName();
      const selected = await ProfileManager.profileExists(selectedProfile2) ? await ProfileManager.getProfile(selectedProfile2) : void 0;
      const registry = selected === void 0 ? {} : {
        registryCacheStore: createProfileRegistryCacheStore(selectedProfile2),
        registrySequenceStore: createProfileRegistrySequenceStore(selectedProfile2),
        tinycloudRegistryUrl: process.env.TC_REGISTRY_URL || selected.tinycloudRegistryUrl
      };
      sharing = () => new TinyCloudNode({
        ...registry,
        newUserHost: DEFAULT_TINYCLOUD_FALLBACK_HOST,
        autoDiscoverLocalNode: false,
        onRegistryFallback: recordRegistryFallbackWarning
      }).sharing;
    }
    const token = parseNativeShareUrl(link2);
    const share = sharing();
    const received = await share.receive(token, { autoSubdelegate: false, useSessionKey: false });
    const value = received.ok ? await received.data.kv.get("", { binary: true }) : void 0;
    const failure = !received.ok ? received.error : value !== void 0 && !value.ok ? value.error : void 0;
    if (failure?.meta?.status === 401 && /: 401 - (?:Invalid invocation: )?delegation-revoked: [A-Za-z0-9]+\s*$/.test(failure.message)) {
      throw new CLIError("SHARE_REVOKED", "This share link has been revoked by its sender.", ExitCode.NOT_FOUND);
    }
    if (!received.ok) throw new Error("native share could not be verified");
    if (value === void 0 || !value.ok || !(value.data.data instanceof Uint8Array)) throw new Error("native share content could not be read");
    return { bytes: value.data.data.slice(), filename: received.data.path.split("/").at(-1) || "share.md" };
  };
  const artifactStore = async () => {
    const node = await authenticatedNode();
    const spaceId = node.restorableSession?.spaceId;
    if (spaceId === void 0) throw new SharePublishAuthorityError({ kind: "owner-space-unresolved", localKey: !node.isSessionOnly, profileName: activeProfileName });
    const store = kvArtifactStore(node.kvForSpace(spaceId));
    const authority = { localKey: !node.isSessionOnly, profileName: activeProfileName };
    const mapped = async (operation) => {
      try {
        return await operation();
      } catch (error) {
        throw scopeDeniedFromArtifactError(error, "artifact storage", authority) ?? artifactSpaceNotReady(error);
      }
    };
    return {
      put: (key, bytes, options) => mapped(() => store.put(key, bytes, options)),
      get: (key) => mapped(() => store.get(key)),
      list: (prefix) => mapped(() => store.list(prefix))
    };
  };
  const renewBearer = async (record, requested) => {
    const now = /* @__PURE__ */ new Date();
    let expiresAt = planShareRenewal(record, { now, ...requested === void 0 ? {} : { expiresAt: requested } });
    const node = await authenticatedNode();
    const session = node.restorableSession;
    const localKey = !node.isSessionOnly;
    let sessionExpiresAt;
    try {
      sessionExpiresAt = node.isSessionOnly && session?.siwe ? extractSiweExpiration(session.siwe) : void 0;
    } catch {
      sessionExpiresAt = void 0;
    }
    if (session?.spaceId === void 0 || session.spaceId !== record.target.spaceId || node.isSessionOnly && sessionExpiresAt === void 0) {
      throw new SharePublishAuthorityError({ kind: "owner-space-unresolved", localKey, profileName: activeProfileName });
    }
    const expiryClamped = sessionExpiresAt !== void 0 && expiresAt > sessionExpiresAt;
    if (expiryClamped && requested !== void 0) {
      throw new SharePublishAuthorityError({ kind: "lifetime-exceeds-session", sessionExpiresAt, reason: "beyond-session", localKey, profileName: activeProfileName });
    }
    expiresAt = new Date(Math.floor((expiryClamped ? sessionExpiresAt : expiresAt).getTime() / 1e3) * 1e3);
    if (expiresAt.getTime() <= Date.now() + 6e4) {
      throw new SharePublishAuthorityError({ kind: "lifetime-exceeds-session", sessionExpiresAt: sessionExpiresAt ?? expiresAt, reason: expiryClamped ? "session-too-close" : "below-minimum", localKey, profileName: activeProfileName });
    }
    const config = await publicConfig();
    try {
      const renewed = await renewNativeShare(node.sharing, record, { viewerOrigin: config.shareOrigin, now, expiresAt });
      return { record: renewed.record, expiryClamped };
    } catch (error) {
      const code4 = typeof error === "object" && error !== null && "code" in error ? error.code : void 0;
      if (code4 === "AUTH_UNAUTHORIZED" || code4 === "PERMISSION_DENIED") {
        throw new SharePublishAuthorityError({ kind: "scope-denied", capability: "sharing delegation", localKey, profileName: activeProfileName });
      }
      throw error;
    }
  };
  const links = createShareLinks({
    signer: async () => {
      const node = await authenticatedNode();
      return { did: node.credentialHolderDid, sign: (digest) => node.signSessionBytes(digest) };
    },
    fetchFn
  });
  return {
    targetAdapter,
    records: input.profileName === void 0 ? createEncryptedSessionHistory() : createEncryptedProfileHistory(profileName, signShareHistoryBytes),
    delivery,
    revocation,
    assertDomainDelivery,
    nativeReader,
    artifactStore,
    links,
    renewBearer
  };
}
async function selectedProfileName() {
  const config = await ProfileManager.getConfig();
  return process.env.TC_PROFILE ?? config.defaultProfile;
}

export {
  parseArtifactVersionPath,
  ArtifactError,
  newArtifactId,
  assertArtifactId,
  listArtifactVersions,
  canonicalMailbox,
  linkFailureReason,
  shortLinkId,
  SharePublishAuthorityError,
  ShareHistoryRetryError,
  ShareHistoryUnreadableError,
  ShareHistoryReadError,
  shareHistoryReason,
  hasUnsafeFilenameCodePoint2 as hasUnsafeFilenameCodePoint,
  canonicalShareFilename2 as canonicalShareFilename,
  ShareReceiveError,
  inspectShare,
  receiveShare,
  redactPublishedShare,
  SharePublishError,
  parseNativeShareUrl,
  SHARE_RENEWAL_MAX_MS,
  ShareRenewalError,
  normalizeShareTarget,
  publishTargetShare,
  ADDRESSED_SHARE_TOO_LARGE_MESSAGE,
  historyRecordForPublishedShare,
  ShareNotifyError,
  recipientMatchesShareRecord,
  shareDeliveryWindowExpiresAt,
  notifyShare,
  ShareRevocationIncompleteError,
  revokeShare,
  listShares,
  showShare,
  sessionHoldsEncryptionDecrypt,
  ShareAuthorityError,
  createEncryptedSessionHistory,
  signShareHistoryBytes,
  createEncryptedProfileHistory,
  profileHistoryFileExists,
  quarantineUnreadableProfileHistory,
  createShareAuthorityAdapters
};
//# sourceMappingURL=chunk-BFM2UHZK.js.map