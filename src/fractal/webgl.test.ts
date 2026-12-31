import test from 'node:test';
import assert from 'node:assert/strict';
import {startAsyncProgramCompile, type ParallelShaderCompileExt} from './webgl';

function createMockGl(options: {
  completeAfterPolls?: number;
  neverComplete?: boolean;
  contextLost?: boolean;
  compileOk?: boolean;
  linkOk?: boolean;
}) {
  let flushCount = 0;
  let completionPolls = 0;
  let compileStatusChecks = 0;
  let linkStatusChecks = 0;
  let deletedShaders = 0;
  let deletedPrograms = 0;
  const COMPLETION_STATUS_KHR = 0x91b1;

  const gl = {
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    createShader: () => ({id: 'fs'}),
    createProgram: () => ({id: 'prog'}),
    shaderSource: () => {},
    compileShader: () => {},
    attachShader: () => {},
    linkProgram: () => {},
    flush: () => {
      flushCount += 1;
    },
    isContextLost: () => Boolean(options.contextLost),
    getProgramParameter: (_prog: unknown, pname: number) => {
      if (pname === COMPLETION_STATUS_KHR) {
        completionPolls += 1;
        if (options.neverComplete) return false;
        return completionPolls >= (options.completeAfterPolls ?? 1);
      }
      if (pname === 0x8b82) {
        linkStatusChecks += 1;
        return options.linkOk ?? true;
      }
      return true;
    },
    getShaderParameter: (_shader: unknown, pname: number) => {
      if (pname === 0x8b81) {
        compileStatusChecks += 1;
        return options.compileOk ?? true;
      }
      return true;
    },
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    deleteShader: () => {
      deletedShaders += 1;
    },
    deleteProgram: () => {
      deletedPrograms += 1;
    },
  };

  const ext: ParallelShaderCompileExt = {COMPLETION_STATUS_KHR};
  return {
    gl: gl as unknown as WebGL2RenderingContext,
    ext,
    getStats: () => ({
      flushCount,
      completionPolls,
      compileStatusChecks,
      linkStatusChecks,
      deletedShaders,
      deletedPrograms,
    }),
  };
}

test('startAsyncProgramCompile flushes immediately on link and periodically while polling', () => {
  const {gl, ext, getStats} = createMockGl({completeAfterPolls: 6});
  const handle = startAsyncProgramCompile(gl, {} as WebGLShader, 'void main(){}', 'Test', ext, 5000);
  assert.ok(handle);
  assert.equal(getStats().flushCount, 1);

  for (let i = 0; i < 5; i++) {
    assert.equal(handle.poll(), 'compiling');
  }
  // Initial flush + periodic flush at poll #4
  assert.equal(getStats().flushCount, 2);
  assert.equal(getStats().linkStatusChecks, 0);

  // Poll #6 completes
  assert.equal(handle.poll(), 'ready');
  assert.equal(getStats().compileStatusChecks, 1);
  assert.equal(getStats().linkStatusChecks, 1);
  assert.equal(getStats().deletedShaders, 1);
  assert.equal(handle.status, 'ready');
});

test('startAsyncProgramCompile falls back safely if COMPLETION_STATUS_KHR stalls past timeout', async () => {
  const {gl, ext, getStats} = createMockGl({neverComplete: true});
  const handle = startAsyncProgramCompile(gl, {} as WebGLShader, 'void main(){}', 'Stalled', ext, 15);
  assert.ok(handle);
  assert.equal(handle.poll(), 'compiling');

  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(handle.poll(), 'ready');
  assert.equal(getStats().linkStatusChecks, 1);
});

test('startAsyncProgramCompile stays in compiling state without erroring while context is lost', () => {
  const {gl, ext, getStats} = createMockGl({contextLost: true});
  const handle = startAsyncProgramCompile(gl, {} as WebGLShader, 'void main(){}', 'Lost', ext, 0);
  assert.ok(handle);
  assert.equal(handle.poll(), 'compiling');
  assert.equal(getStats().compileStatusChecks, 0);
  assert.equal(getStats().deletedPrograms, 0);
});
