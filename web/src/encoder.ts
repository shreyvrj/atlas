import { Tokenizer } from '@huggingface/tokenizers'
import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'

// Keep inference and both WASM assets on the same origin as the archive.
export async function loadEncoder(base: string) {
  env.wasm.numThreads = 1
  env.wasm.wasmPaths = {
    wasm: new URL(wasm, import.meta.url).href,
    mjs: new URL(mjs, import.meta.url).href,
  }
  const [model, config, session] = await Promise.all([
    fetch(base + 'model/tokenizer.json').then((r) => r.json()),
    fetch(base + 'model/tokenizer_config.json').then((r) => r.json()),
    InferenceSession.create(base + 'model/model_quantized.onnx', { executionProviders: ['wasm'] }),
  ])
  const tokenizer = new Tokenizer(model, config)
  return async (query: string) => {
    const { ids, attention_mask } = tokenizer.encode(query)
    const tensor = (values: number[]) =>
      new Tensor('int64', BigInt64Array.from(values, BigInt), [1, ids.length])
    const output = await session.run({
      input_ids: tensor(ids),
      attention_mask: tensor(attention_mask),
      token_type_ids: tensor(ids.map(() => 0)),
    })
    // BGE uses the first token, normalized to unit length.
    const cls = (output.last_hidden_state.data as Float32Array).slice(0, 384)
    const norm = Math.hypot(...cls)
    return cls.map((x) => x / norm)
  }
}
