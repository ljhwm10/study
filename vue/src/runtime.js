/**
 * 运行时：模板编译、自动解包与应用挂载 (Runtime / Compiler)
 */
import { effect, queueJob } from './reactivity.js';
import { invokeHooks, createComponentInstance, setCurrentInstance } from './lifecycle.js';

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

// 包装 effect，使用异步队列调度 DOM 更新
// 首次渲染同步执行，后续更新通过 queueJob 推入微任务队列
// 同一个 tick 内多次数据变化，DOM 只更新一次
function instanceEffect(instance, fn) {
    let isFirst = true;

    const update = () => {
        invokeHooks(instance.bu);  // beforeUpdate
        fn();
        invokeHooks(instance.u);   // updated
    };

    effect(() => {
        if (isFirst) {
            // 首次运行是初始渲染，同步执行，不触发 update 钩子
            fn();
            isFirst = false;
        } else {
            // 后续更新推入异步队列，合并同一 tick 内的多次变化
            queueJob(update);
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

export function createApp(options) {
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
}
