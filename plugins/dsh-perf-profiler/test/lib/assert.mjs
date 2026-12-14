/**
 * Tiny dependency-free assertions for the dsh-perf-profiler suite.
 *
 * Deliberately small: the suite runs on the Electron-bundled Node, so it must
 * not depend on any npm package (including a test framework). Every helper
 * throws {@link AssertionError} with a message that prints the actual value,
 * so a failing run is self-explanatory.
 */

/** Failure raised by every assertion helper. */
export class AssertionError extends Error {
  constructor(message) {
    super(message)
    this.name = 'AssertionError'
  }
}

/** Render a value compactly for failure messages. */
export function show(value, limit = 500) {
  let text
  if (typeof value === 'string') {
    text = JSON.stringify(value)
  } else if (typeof value === 'number' && Number.isNaN(value)) {
    text = 'NaN'
  } else if (typeof value === 'function') {
    text = `[function ${value.name || 'anonymous'}]`
  } else {
    try {
      text = JSON.stringify(value)
    } catch {
      text = String(value)
    }
    if (text === undefined) text = String(value)
  }
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

/** Throw a plain assertion failure. */
export function fail(message) {
  throw new AssertionError(message)
}

/** Assert `value` is truthy. */
export function ok(value, message = 'expected a truthy value') {
  if (!value) fail(`${message}; got ${show(value)}`)
}

/** Assert a strict (Object.is) equality. */
export function equal(actual, expected, message = 'values differ') {
  if (!Object.is(actual, expected)) {
    fail(`${message}: expected ${show(expected)}, got ${show(actual)}`)
  }
}

/** Assert two plain JSON-like values are structurally equal. */
export function deepEqual(actual, expected, message = 'values differ') {
  const difference = firstDifference(actual, expected, '$')
  if (difference !== undefined) fail(`${message}: ${difference}`)
}

function firstDifference(actual, expected, path) {
  if (Object.is(actual, expected)) return undefined
  if (typeof actual !== typeof expected) {
    return `${path}: expected ${show(expected)}, got ${show(actual)}`
  }
  if (actual === null || expected === null || typeof actual !== 'object') {
    return `${path}: expected ${show(expected)}, got ${show(actual)}`
  }
  if (Array.isArray(actual) !== Array.isArray(expected)) {
    return `${path}: expected ${Array.isArray(expected) ? 'array' : 'object'}, got ${Array.isArray(actual) ? 'array' : 'object'}`
  }
  if (Array.isArray(actual)) {
    if (actual.length !== expected.length) {
      return `${path}: expected ${expected.length} item(s) ${show(expected)}, got ${actual.length} item(s) ${show(actual)}`
    }
    for (let index = 0; index < actual.length; index++) {
      const difference = firstDifference(actual[index], expected[index], `${path}[${index}]`)
      if (difference !== undefined) return difference
    }
    return undefined
  }
  const actualKeys = Object.keys(actual).sort()
  const expectedKeys = Object.keys(expected).sort()
  if (actualKeys.length !== expectedKeys.length || actualKeys.some((key, index) => key !== expectedKeys[index])) {
    return `${path}: expected keys ${show(expectedKeys)}, got ${show(actualKeys)}`
  }
  for (const key of expectedKeys) {
    const difference = firstDifference(actual[key], expected[key], `${path}.${key}`)
    if (difference !== undefined) return difference
  }
  return undefined
}

/** Assert `text` contains `needle`. */
export function includes(text, needle, message = 'missing substring') {
  const haystack = String(text)
  if (!haystack.includes(needle)) {
    fail(`${message}: expected to find ${show(needle)} in ${show(haystack)}`)
  }
}

/** Assert `text` does not contain `needle`. */
export function notIncludes(text, needle, message = 'unexpected substring') {
  const haystack = String(text)
  if (haystack.includes(needle)) {
    fail(`${message}: expected not to find ${show(needle)} in ${show(haystack)}`)
  }
}

/** Assert `text` matches a regular expression. */
export function match(text, pattern, message = 'text did not match') {
  if (!pattern.test(String(text))) {
    fail(`${message}: ${show(String(text))} did not match ${pattern}`)
  }
}

/** Assert a number is within `tolerance` of `expected`. */
export function approx(actual, expected, tolerance = 1e-9, message = 'number differs') {
  if (typeof actual !== 'number' || Number.isNaN(actual) || Math.abs(actual - expected) > tolerance) {
    fail(`${message}: expected ${expected} ± ${tolerance}, got ${show(actual)}`)
  }
}

/** Assert a synchronous function throws (optionally matching `messagePattern`). */
export function throws(fn, messagePattern, message = 'expected function to throw') {
  let thrown
  try {
    fn()
  } catch (error) {
    thrown = error
  }
  if (thrown === undefined) fail(message)
  if (messagePattern !== undefined && !messagePattern.test(String(thrown?.message ?? thrown))) {
    fail(`${message}: thrown error ${show(String(thrown?.message ?? thrown))} did not match ${messagePattern}`)
  }
  return thrown
}

/** Assert a promise rejects (optionally matching `messagePattern`). */
export async function rejects(promiseOrFn, messagePattern, message = 'expected promise to reject') {
  let thrown
  try {
    await (typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn)
  } catch (error) {
    thrown = error
  }
  if (thrown === undefined) fail(message)
  if (messagePattern !== undefined && !messagePattern.test(String(thrown?.message ?? thrown))) {
    fail(`${message}: rejected with ${show(String(thrown?.message ?? thrown))} which did not match ${messagePattern}`)
  }
  return thrown
}
