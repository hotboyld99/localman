/** Type declarations shown by Monaco's autocomplete in script editors. Mirrors core/scripts/prelude.js. */
export const PM_TYPES = `
interface VariableScope {
  /** Value of a variable, or undefined. */
  get(key: string): string | undefined;
  /** Sets a variable (objects are stored as JSON). Saved after the script runs. */
  set(key: string, value: unknown): void;
  unset(key: string): void;
  has(key: string): boolean;
  clear(): void;
  toObject(): Record<string, string>;
  /** Replaces {{variables}} and dynamic variables like {{$randomUUID}}. */
  replaceIn(text: string): string;
}
interface Assertion {
  to: Assertion; be: Assertion; been: Assertion; is: Assertion; that: Assertion; which: Assertion; and: Assertion;
  has: Assertion; have: Assertion; with: Assertion; at: Assertion; of: Assertion; not: Assertion; deep: Assertion;
  ok: Assertion; true: Assertion; false: Assertion; null: Assertion; undefined: Assertion; exist: Assertion; empty: Assertion;
  equal(value: unknown): Assertion; eql(value: unknown): Assertion; include(value: unknown): Assertion;
  property(name: string, value?: unknown): Assertion; a(type: string): Assertion; an(type: string): Assertion;
  above(n: number): Assertion; below(n: number): Assertion; least(n: number): Assertion; most(n: number): Assertion;
  lengthOf(n: number): Assertion; match(re: RegExp): Assertion; oneOf(list: unknown[]): Assertion;
  toBe(v: unknown): Assertion; toEqual(v: unknown): Assertion; toBeDefined(): Assertion; toBeUndefined(): Assertion;
  toBeNull(): Assertion; toBeTruthy(): Assertion; toBeFalsy(): Assertion; toContain(v: unknown): Assertion;
  toHaveProperty(name: string, value?: unknown): Assertion; toHaveLength(n: number): Assertion; toMatch(re: RegExp | string): Assertion;
  toBeGreaterThan(n: number): Assertion; toBeLessThan(n: number): Assertion;
}
interface PmResponse {
  code: number; status: string; responseTime: number; responseSize: number;
  headers: { get(name: string): string | undefined; has(name: string): boolean; toObject(): Record<string, string> };
  text(): string;
  /** Parsed JSON body (throws if the body is not JSON). */
  json(): any;
  to: {
    have: { status(code: number | string): void; header(name: string, value?: string): void; body(text?: string): void; jsonBody(path?: string): void };
    be: { ok: void; success: void; error: void; json: void };
  };
}
interface PmRequest {
  method: string;
  url: { toString(): string; update(url: string): void };
  headers: {
    get(name: string): string | undefined; has(name: string): boolean; toObject(): Record<string, string>;
    add(header: { key: string; value: string }): void; upsert(header: { key: string; value: string }): void; remove(name: string): void;
  };
  body: { raw: string | null };
}
declare const pm: {
  info: { eventName: 'prerequest' | 'test'; requestName: string; requestId: string };
  /** Active environment (persisted). */
  environment: VariableScope & { name?: string };
  /** Variables of the request's collection (persisted). */
  collectionVariables: VariableScope;
  /** Global variables (persisted). */
  globals: VariableScope;
  /** Local variables for this send; get() resolves local > environment > collection > global. */
  variables: VariableScope;
  request: PmRequest;
  /** Post-response scripts only. */
  response: PmResponse;
  test(name: string, fn: () => void | Promise<void>): void;
  expect(value: unknown): Assertion;
};
/** Simplified API */
declare function test(name: string, fn: () => void | Promise<void>): void;
declare function expect(value: unknown): Assertion;
declare const response: { status: number; statusText: string; headers: Record<string, string>; time: number; size: number; json(): any; text(): string };
declare const crypto: { randomUUID(): string; getRandomValues<T extends ArrayLike<number>>(array: T): T };
declare function btoa(text: string): string;
declare function atob(base64: string): string;
`;
