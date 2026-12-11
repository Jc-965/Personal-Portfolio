/** Small WebGL2 helpers. Every function throws on failure so the caller can fall back. */

/** Programs that were submitted for linking and have not been checked yet. */
export interface PendingPrograms {
  /** True once every program can be checked without a wait. Always true without KHR_parallel_shader_compile. */
  settled(): boolean
  /** Returns the linked programs in the order given, or throws with the log of the first one that failed. */
  finish(): WebGLProgram[]
  /** Deletes the programs. Safe to call after finish has thrown. */
  dispose(): void
}

/**
 * Compiles and links one program per [vertex, fragment] pair without reading a status. A status read waits for
 * the compile, which takes 50 to 100 ms for a program the browser has never seen. With
 * KHR_parallel_shader_compile the links run off the page's thread and `settled` polls for them. Without it
 * `settled` is true at once and `finish` waits, as a status read always did.
 */
export function beginPrograms(gl: WebGL2RenderingContext, sources: readonly (readonly [string, string])[]): PendingPrograms {
  const parallel = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null
  const entries: { program: WebGLProgram; shaders: WebGLShader[] }[] = []
  const dispose = () => {
    for (const { program, shaders } of entries) {
      for (const shader of shaders) gl.deleteShader(shader)
      gl.deleteProgram(program)
    }
    entries.length = 0
  }
  try {
    for (const [vertex, fragment] of sources) {
      const program = gl.createProgram()
      if (!program) throw new Error('createProgram failed')
      const entry = { program, shaders: [] as WebGLShader[] }
      entries.push(entry)
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
        const shader = gl.createShader(type)
        if (!shader) throw new Error('createShader failed')
        entry.shaders.push(shader)
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        gl.attachShader(program, shader)
      }
      gl.linkProgram(program)
    }
  } catch (error) {
    dispose()
    throw error
  }
  return {
    settled: () => !parallel || entries.every(({ program }) => gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)),
    finish() {
      for (const { program, shaders } of entries) {
        if (gl.getProgramParameter(program, gl.LINK_STATUS)) continue
        const log = [gl.getProgramInfoLog(program), ...shaders.map((shader) => gl.getShaderInfoLog(shader))].filter(Boolean).join('\n')
        dispose()
        throw new Error(`program link failed: ${log}`)
      }
      // A linked program keeps its code after its shaders are deleted.
      for (const { shaders } of entries) {
        for (const shader of shaders) gl.deleteShader(shader)
        shaders.length = 0
      }
      return entries.map(({ program }) => program)
    },
    dispose,
  }
}

export function createTexture(gl: WebGL2RenderingContext, filter: number): WebGLTexture {
  const texture = gl.createTexture()
  if (!texture) throw new Error('createTexture failed')
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return texture
}

/** Collects uniform locations once so the frame loop never queries by name. */
export function uniformsOf<K extends string>(gl: WebGL2RenderingContext, program: WebGLProgram, names: readonly K[]): Record<K, WebGLUniformLocation | null> {
  const out = {} as Record<K, WebGLUniformLocation | null>
  for (const name of names) out[name] = gl.getUniformLocation(program, name)
  return out
}
