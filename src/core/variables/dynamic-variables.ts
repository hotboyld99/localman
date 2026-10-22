const FIRST = ['John', 'Jane', 'Alex', 'Maria', 'Linh', 'Minh', 'Sam', 'Chris'];
const LAST = ['Smith', 'Nguyen', 'Garcia', 'Tran', 'Brown', 'Le', 'Johnson', 'Pham'];
const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789';

const randomInt = (max: number) => Math.floor(Math.random() * max);
const pick = <T>(list: readonly T[]) => list[randomInt(list.length)] as T;

/** Postman-compatible `{{$name}}` generators. Each occurrence produces a fresh value. */
export const DYNAMIC_VARIABLES: Record<string, () => string> = {
  $timestamp: () => String(Math.floor(Date.now() / 1000)),
  $isoTimestamp: () => new Date().toISOString(),
  $randomUUID: () => crypto.randomUUID(),
  $guid: () => crypto.randomUUID(),
  $randomInt: () => String(randomInt(1001)),
  $randomBoolean: () => String(Math.random() < 0.5),
  $randomAlphaNumeric: () => pick([...ALNUM]),
  $randomFirstName: () => pick(FIRST),
  $randomLastName: () => pick(LAST),
  $randomEmail: () => `${pick(FIRST).toLowerCase()}.${pick(LAST).toLowerCase()}${randomInt(1000)}@example.com`,
};
