import test from "ava"
import * as fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { generateRouteTypes } from "../../src/generators/index.js"

const here = path.dirname(fileURLToPath(import.meta.url))
const srcIndex = path.resolve(here, "../../src/index.ts")

type Teardown = { teardown: (fn: () => Promise<void>) => void }

const generate = async (
  t: Teardown,
  route: string,
  specBody: string
): Promise<string> => {
  const packageDir = await fs.mkdtemp(path.join(here, "tmp-fixture-"))
  t.teardown(() => fs.rm(packageDir, { recursive: true, force: true }))
  const apiDir = path.join(packageDir, "pages", "api")
  await fs.mkdir(apiDir, { recursive: true })
  await fs.writeFile(
    path.join(apiDir, "route.ts"),
    `import { z } from "zod"
import { createWithRouteSpec } from ${JSON.stringify(srcIndex)}
const withRouteSpec = createWithRouteSpec({
  apiName: "test",
  productionServerUrl: "https://example.com",
  authMiddlewareMap: {},
  globalMiddlewares: [],
} as any)
export default withRouteSpec({
  methods: ["GET"],
  auth: "none",
  ${specBody}
  handler: () => {},
} as any)(async () => {})
`
  )
  const outputFile = path.join(packageDir, "out.ts")
  await generateRouteTypes({
    packageDir,
    outputFile,
    mapFilePathToHTTPRoute: () => route,
  })
  return (await fs.readFile(outputFile, "utf8")).replace(/\s+/g, " ")
}

const refinedQuery = (refinement: string) => `queryParams: z.object({
    id: z.string(),
    a: z.string().optional(),
    b: z.string().optional(),
  })${refinement},`

test("refine() query params without a path parameter", async (t) => {
  const out = await generate(
    t,
    "/items",
    refinedQuery(".refine((v) => v.a || v.b)")
  )
  t.regex(out, /queryParams: \{ id: string a\?: string \| undefined b\?: /)
})

test("superRefine() query params without a path parameter", async (t) => {
  const out = await generate(
    t,
    "/items",
    refinedQuery(".superRefine(() => {})")
  )
  t.regex(out, /queryParams: \{ id: string a\?: /)
})

test("refine() query params still drop the path parameter", async (t) => {
  const out = await generate(
    t,
    "/items/[id]",
    refinedQuery(".refine((v) => v.a || v.b)")
  )
  t.regex(out, /queryParams: \{ a\?: string \| undefined b\?: /)
  t.notRegex(out, /queryParams: \{ id/)
})

test("superRefine() query params still drop the path parameter", async (t) => {
  const out = await generate(
    t,
    "/items/[id]",
    refinedQuery(".superRefine(() => {})")
  )
  t.regex(out, /queryParams: \{ a\?: /)
  t.notRegex(out, /queryParams: \{ id/)
})

test("plain query params still drop the path parameter", async (t) => {
  const out = await generate(t, "/items/[id]", refinedQuery(""))
  t.regex(out, /queryParams: \{ a\?: /)
  t.notRegex(out, /queryParams: \{ id/)
})

const literalOut = async (t: Teardown, literal: string) => {
  const out = await generate(
    t,
    "/lit",
    `queryParams: z.object({ v: ${literal} }),`
  )
  return /queryParams: \{ v\??: (.*?) \} jsonBody/.exec(out)?.[1]
}

test("literal: negative number", async (t) => {
  t.is(await literalOut(t, "z.literal(-1)"), "-1")
})

test("literal: positive number and string are unchanged", async (t) => {
  t.is(await literalOut(t, "z.literal(2)"), "2")
  t.is(await literalOut(t, 'z.literal("hi")'), '"hi"')
})

test("literal: null", async (t) => {
  t.is(await literalOut(t, "z.literal(null)"), "null")
})

test("literal: multiple values", async (t) => {
  t.is(await literalOut(t, 'z.literal(["a", "b"])'), '"a" | "b"')
})

test("literal: undefined does not crash", async (t) => {
  t.is(await literalOut(t, "z.literal(undefined)"), "undefined")
})

test("literal: bigint does not crash", async (t) => {
  t.is(await literalOut(t, "z.literal(5n)"), "5n")
})

test("literal: empty list matches nothing", async (t) => {
  t.is(await literalOut(t, "z.literal([])"), "never")
})
