import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp, parseModelOutput } from "./server.mjs";

let server;
let base;

before(async () => {
  server = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

async function triage(body) {
  const response = await fetch(`${base}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test("корректная заявка возвращает тему и черновик", async () => {
  const { status, body } = await triage({ text: "Когда будет доставка в Казань?" });
  assert.equal(status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.topic, "delivery");
  assert.ok(body.draft.trim().length > 0);
});

for (const [name, raw] of [
  ["битый JSON", "{"],
  ["нет поля text", {}],
  ["text не строка", { text: 42 }],
  ["пустая строка", { text: "" }],
  ["только пробелы", { text: "   \n" }],
  ["тело null", "null"],
]) {
  test(`невалидный ввод: ${name} → 400 invalid_input`, async () => {
    const { status, body } = await triage(raw);
    assert.equal(status, 400);
    assert.deepEqual(body, { status: "invalid_input" });
  });
}

for (const tag of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`сбой модели ${tag} → manual_review без черновика`, async () => {
    const started = Date.now();
    const { status, body } = await triage({ text: `Где мой заказ? ${tag}` });
    assert.equal(status, 200);
    assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
    assert.ok(Date.now() - started < 800, "ожидание модели должно обрываться по таймауту");
  });
}

test("parseModelOutput отсекает ответы не по контракту", () => {
  assert.equal(parseModelOutput('{"topic":"delivery"}'), null);
  assert.equal(parseModelOutput('{"topic":"delivery","draft":42}'), null);
  assert.equal(parseModelOutput("[]"), null);
  assert.deepEqual(parseModelOutput('{"topic":"other","draft":" Ок "}'), { topic: "other", draft: "Ок" });
});
