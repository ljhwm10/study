/**
 * 组件实例与生命周期 (Lifecycle Hooks)
 */
let currentInstance = null;

export function getCurrentInstance() {
    return currentInstance;
}

export function setCurrentInstance(instance) {
    currentInstance = instance;
}

// 创建组件实例，用缩写属性名（与 Vue 3 源码一致）
export function createComponentInstance() {
    return {
        isMounted: false,
        bm: null,   // beforeMount
        m: null,    // mounted
        bu: null,   // beforeUpdate
        u: null,    // updated
        bum: null,  // beforeUnmount
        um: null,   // unmounted
    };
}

// 通用的生命周期注册工厂
function createHook(lifecycle) {
    return (hook) => {
        const instance = currentInstance;
        if (instance) {
            (instance[lifecycle] || (instance[lifecycle] = [])).push(hook);
        } else {
            console.warn(`${lifecycle} hook 只能在 setup() 中调用`);
        }
    };
}

export const onBeforeMount   = createHook('bm');
export const onMounted       = createHook('m');
export const onBeforeUpdate  = createHook('bu');
export const onUpdated       = createHook('u');
export const onBeforeUnmount = createHook('bum');
export const onUnmounted     = createHook('um');

// 批量调用某个生命周期的所有回调
export function invokeHooks(hooks) {
    if (hooks) {
        hooks.forEach(fn => fn());
    }
}
