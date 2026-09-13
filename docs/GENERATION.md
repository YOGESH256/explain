# Generating a .explain file from a topic (workstream F)

```
# .env (loaded by the CLI) or the shell. OpenRouter wins when both are set.
OPENROUTER_API_KEY=...             # openrouter.ai; model via OPENROUTER_MODEL, default google/gemini-2.5-flash
GEMINI_API_KEY=...                 # Google AI Studio; model via GEMINI_MODEL, default gemini-2.5-flash

npm run explain -- make "How HTTPS works" --lang hi --seconds 90     # topic → .explain → video, slides, web
npm run explain -- gen "How HTTPS works" --lang hi -o https-hi.explain  # just the file
```

No SDK, one HTTPS call per step, `src/llm/client.ts`. OpenRouter uses the OpenAI-compatible chat API with
`response_format: json_object` for the emit step; any model id from openrouter.ai/models works. The local-Ollama path from the original plan is not built; the `LlmClient` interface
(two methods) is all an Ollama client would need.

## Two calls, then the compiler is the judge

1. **Outline** (plain text). The model plans 6 to 10 scenes and picks a block type for each from a cheat sheet
   that says what each block is for and how much text fits.
2. **Emit** (JSON). The model converts the outline into the document JSON, with `docs/explain.schema.json` in
   the prompt. Gemini's JSON mode guarantees syntax; the schema limits (max lengths, item counts) keep text
   short enough for a video frame.

Then, in code, with no model involved:
- validate against the schema with Ajv;
- print JSON to `.explain` text (`src/core/print.ts`): the text file is the artifact, not the JSON;
- parse it back and run the real layout solver.

If any step fails, the error text is sent back with the previous output and the model tries again, at most 3
attempts (`maxAttempts`). A layout error ("cannot fit even at minimum font size; use fewer nodes") is the
compiler telling the model to shorten something, which is exactly the feedback a human would give.

## What the generator never does

It never touches coordinates, fonts or sizes. Layout correctness does not depend on the model. A bad model can
only produce a boring or wrong script, never an overlapping frame.

## Tests

`tests/f-generate.test.ts` drives the loop with a fake client: happy path, invalid JSON, schema failure,
layout failure, give-up, and the exact Gemini request shape. No network in tests.

## Evaluation harness (todo)

20 topics x 3 languages, metrics: attempts to compile, scene count, block variety, human 1 to 5 rubric.
