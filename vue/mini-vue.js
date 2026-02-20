/**
 * =========================================
 * 1. 响应式系统 (Reactivity System)
 * =========================================
 */
let activeEffect = null;
const targetMap = new WeakMap();

function track(target, key) {
    if (!activeEffect) return;
    let depsMap = targetMap.get(target);
    if (!depsMap) targetMap.set(target, (depsMap = new Map()));
    let dep = depsMap.get(key);
    if (!dep) depsMap.set(key, (dep = new Set()));
    dep.add(activeEffect);
}

function trigger(target, key) {
    const depsMap = targetMap.get(target);
    if (!depsMap) return;
    const dep = depsMap.get(key);
    if (dep) {
        dep.forEach(effectFn => effectFn());
    }
}

function isObject(val) {
    return val !== null && typeof val === 'object';
}

// --- reactive 实现 ---
function createReactiveObject(target, shallow = false) {
    if (!isObject(target)) {
        console.warn(`reactive() 需要接收一个对象，收到的是: ${typeof target}`);
        return target;
    }
    return new Proxy(target, {
        get(obj, key, receiver) {
            track(obj, key);
            const res = Reflect.get(obj, key, receiver);
            // shallowReactive: 不对嵌套对象做深层代理
            if (shallow) return res;
            // reactive: 嵌套对象递归代理（惰性）
            if (isObject(res)) return reactive(res);
            return res;
        },
        set(obj, key, value, receiver) {
            const oldValue = obj[key];
            const res = Reflect.set(obj, key, value, receiver);
            if (oldValue !== value) {
                trigger(obj, key);
            }
            return res;
        }
    });
}

export function reactive(target) {
    return createReactiveObject(target, false);
}

// --- shallowReactive 实现 ---
// 只有根级属性是响应式的，嵌套对象不会被 reactive 包裹
export function shallowReactive(target) {
    return createReactiveObject(target, true);
}

// --- ref 实现 ---
function convert(value) {
    return isObject(value) ? reactive(value) : value;
}

class RefImpl {
    constructor(value, _shallow = false) {
        this._shallow = _shallow;
        this._rawValue = value;
        this._value = _shallow ? value : convert(value);
        this.__v_isRef = true;
    }
    get value() {
        track(this, 'value');
        return this._value;
    }
    set value(newValue) {
        if (newValue !== this._rawValue) {
            this._rawValue = newValue;
            this._value = this._shallow ? newValue : convert(newValue);
            trigger(this, 'value');
        }
    }
}

// 内部工厂函数，ref 和 shallowRef 都通过它创建
function createRef(value, shallow) {
    return new RefImpl(value, shallow);
}

export function ref(value) {
    return createRef(value, false);
}

// --- shallowRef 实现 ---
// .value 不会被 reactive 深层代理，只有 .value 本身的替换才会触发响应
export function shallowRef(value) {
    return createRef(value, true);
}

export function effect(fn) {
    const _effect = function() {
        activeEffect = _effect;
        fn();
        activeEffect = null;
    };
    _effect();
}

/**
 * =========================================
 * 2. 组件实例与生命周期 (Lifecycle Hooks)
 * =========================================
 */
let currentInstance = null;

export function getCurrentInstance() {
    return currentInstance;
}

function setCurrentInstance(instance) {
    currentInstance = instance;
}

// 创建组件实例，用缩写属性名（与 Vue 3 源码一致）
function createComponentInstance() {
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
function invokeHooks(hooks) {
    if (hooks) {
        hooks.forEach(fn => fn());
    }
}

/**
 * =========================================
 * 3. 编译器与模板自动解包
 * =========================================
 */

// 自动解包 ref (Template Unwrapping)
function proxyRefs(objectWithRefs) {
    return new Proxy(objectWithRefs, {
        get(target, key) {
            const res = Reflect.get(target, key);
            return res && res.__v_isRef ? res.value : res;
        },
        set(target, key, value) {
            const existing = target[key];
            if (existing && existing.__v_isRef) {
                existing.value = value;
                return true;
            }
            return Reflect.set(target, key, value);
        }
    });
}

function getVal(context, path) {
    return path.split('.').reduce((acc, key) => acc[key], context);
}

function setVal(context, path, value) {
    const keys = path.split('.');
    const lastKey = keys.pop();
    const target = keys.reduce((acc, key) => acc[key], context);
    target[lastKey] = value;
}

// 包装 effect，在 DOM 更新前后触发 beforeUpdate / updated 钩子
function instanceEffect(instance, fn) {
    let isFirst = true;
    effect(() => {
        if (isFirst) {
            // 首次运行是初始渲染，不触发 update 钩子
            fn();
            isFirst = false;
        } else {
            invokeHooks(instance.bu);  // beforeUpdate
            fn();
            invokeHooks(instance.u);   // updated
        }
    });
}

function compile(node, context, instance) {
    if (node.nodeType === 3) {
        const reg = /\{\{\s*(.*?)\s*\}\}/g;
        const originalText = node.textContent;
        if (reg.test(originalText)) {
            instanceEffect(instance, () => {
                node.textContent = originalText.replace(reg, (_, expr) => {
                    return getVal(context, expr.trim());
                });
            });
        }
    }

    if (node.nodeType === 1) {
        const attrs = node.attributes;
        Array.from(attrs).forEach(attr => {
            const name = attr.name;
            const expr = attr.value;

            if (name === 'v-model') {
                instanceEffect(instance, () => {
                    node.value = getVal(context, expr);
                });
                node.addEventListener('input', e => {
                    setVal(context, expr, e.target.value);
                });
            }

            if (name.startsWith('@')) {
                const eventName = name.slice(1);
                node.addEventListener(eventName, context[expr]);
            }
        });
    }

    if (node.childNodes && node.childNodes.length) {
        node.childNodes.forEach(child => compile(child, context, instance));
    }
}

export const createApp = (options) => {
    let instance = null;
    let root = null;

    return {
        mount(selector) {
            root = document.querySelector(selector);
            instance = createComponentInstance();

            // setup() 期间设置 currentInstance，使 onXxx 钩子能注册到实例上
            setCurrentInstance(instance);
            const setupResult = options.setup();
            setCurrentInstance(null);

            const context = proxyRefs(setupResult);

            // --- beforeMount ---
            invokeHooks(instance.bm);

            // 编译模板 & 首次渲染
            compile(root, context, instance);

            // --- mounted ---
            instance.isMounted = true;
            invokeHooks(instance.m);
        },

        unmount() {
            if (!instance || !root) return;

            // --- beforeUnmount ---
            invokeHooks(instance.bum);

            // 清空 DOM
            root.innerHTML = '';

            // --- unmounted ---
            invokeHooks(instance.um);
            instance = null;
        }
    };
};
