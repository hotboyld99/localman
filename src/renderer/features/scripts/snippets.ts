export interface Snippet {
  label: string;
  code: string;
}

export const PRE_REQUEST_SNIPPETS: Snippet[] = [
  { label: 'Set an environment variable', code: 'pm.environment.set("key", "value");' },
  { label: 'Set a random UUID', code: 'pm.environment.set("request_id", crypto.randomUUID());' },
  { label: 'Set the current timestamp', code: 'pm.environment.set("timestamp", Date.now().toString());' },
  { label: 'Set a random number', code: 'pm.variables.set("random_number", Math.floor(Math.random() * 1000));' },
  { label: 'Set a random email', code: 'pm.variables.set("email", pm.variables.replaceIn("{{$randomEmail}}"));' },
  { label: 'Get a variable', code: 'const value = pm.variables.get("key");' },
  { label: 'Set a collection variable', code: 'pm.collectionVariables.set("key", "value");' },
  { label: 'Add a header', code: 'pm.request.headers.upsert({ key: "X-Request-Id", value: crypto.randomUUID() });' },
  { label: 'Basic auth header', code: 'pm.request.headers.upsert({ key: "Authorization", value: "Basic " + btoa("user:password") });' },
];

export const POST_RESPONSE_SNIPPETS: Snippet[] = [
  { label: 'Status code is 200', code: 'pm.test("Status code is 200", function () {\n  pm.response.to.have.status(200);\n});' },
  { label: 'Response time below 500 ms', code: 'pm.test("Response time is less than 500ms", function () {\n  pm.expect(pm.response.responseTime).to.be.below(500);\n});' },
  {
    label: 'Save a value from the JSON response',
    code: 'const json = pm.response.json();\npm.environment.set("token", json.token);',
  },
  {
    label: 'Check a JSON value',
    code: 'pm.test("Has an id", function () {\n  const json = pm.response.json();\n  pm.expect(json.id).to.exist;\n});',
  },
  { label: 'Body contains text', code: 'pm.test("Body contains text", function () {\n  pm.expect(pm.response.text()).to.include("success");\n});' },
  { label: 'Has a header', code: 'pm.test("Content-Type is present", function () {\n  pm.response.to.have.header("Content-Type");\n});' },
  { label: 'Log the response', code: 'console.log(pm.response.json());' },
];
