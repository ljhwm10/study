/**
 * Mini Vue 3 - 公共 API 入口
 *
 * 结构参考 Vue 3 的包划分：
 *   src/reactivity.js  →  @vue/reactivity
 *   src/lifecycle.js   →  @vue/runtime-core (lifecycle)
 *   src/runtime.js     →  @vue/runtime-dom  (compiler + mount)
 */

export { reactive, shallowReactive, ref, shallowRef, effect } from './src/reactivity.js';

export {
    getCurrentInstance,
    onBeforeMount,
    onMounted,
    onBeforeUpdate,
    onUpdated,
    onBeforeUnmount,
    onUnmounted,
} from './src/lifecycle.js';

export { createApp } from './src/runtime.js';
