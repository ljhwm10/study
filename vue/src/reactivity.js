/**
 * 响应式系统 (Reactivity System)
 */
let activeEffect = null;
let shouldTrack = true;  // 控制是否追踪
const targetMap = new WeakMap();

export function pauseTracking() {
    shouldTrack = false;
}

export function enableTracking() {
    shouldTrack = true;
}

export function isTracking() {
    return shouldTrack && !!activeEffect;
}

export function track(target, key) {
    if (!activeEffect || !shouldTrack) return;
    let depsMap = targetMap.get(target);
    if (!depsMap) targetMap.set(target, (depsMap = new Map()));
    let dep = depsMap.get(key);
    if (!dep) depsMap.set(key, (dep = new Set()));
    dep.add(activeEffect);
}

// 触发单个 effect：如果有 scheduler 则调用 scheduler，否则直接执行
function triggerEffect(effectFn) {
    if (effectFn._scheduler) {
        effectFn._scheduler();
    } else {
        effectFn();
    }
}

export function trigger(target, key) {
    // 如果处于暂停追踪状态（如在数组 mutation 方法执行中），则不触发依赖
    if (!shouldTrack) return;

    const depsMap = targetMap.get(target);
    if (!depsMap) return;

    // 数组特殊处理
    if (Array.isArray(target)) {
        // 数组的 push/pop/shift/unshift/splice 等方法会修改 length
        if (key === 'length') {
            // 触发 length 本身的依赖
            const lengthDep = depsMap.get('length');
            if (lengthDep) {
                lengthDep.forEach(effectFn => triggerEffect(effectFn));
            }
            // 当数组长度变化时，触发所有索引的依赖
            depsMap.forEach((dep, k) => {
                if (k !== 'length') {
                    dep.forEach(effectFn => triggerEffect(effectFn));
                }
            });
        }
        // 通过索引赋值时（如 arr[0] = x），如果索引 >= length，也需要触发 length 的依赖
        if (typeof key === 'symbol') {
            // symbol 类型的 key（如迭代器方法）不处理
            return;
        }
        const length = depsMap.get('length');
        if (length) {
            // 索引 >= 旧 length 时，触发 length 依赖
            const effects = [];
            length.forEach(effectFn => effects.push(effectFn));
            effects.forEach(effectFn => triggerEffect(effectFn));
        }
    }

    const dep = depsMap.get(key);
    if (dep) {
        dep.forEach(effectFn => triggerEffect(effectFn));
    }
}

function isObject(val) {
    return val !== null && typeof val === 'object';
}

// --- 数组 mutation 方法拦截 ---
const arrayMethods = ['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse'];
const arrayInstrumentations = {};

arrayMethods.forEach(method => {
    const original = Array.prototype[method];
    arrayInstrumentations[method] = function(...args) {
        // mutation 方法执行时暂停依赖追踪，避免 effect 内部递归触发
        let result;
        if (arrayMethods.includes(method)) {
            pauseTracking();
            try {
                // 先执行原始方法
                result = original.apply(this, args);
            } finally {
                enableTracking();
            }
        } else {
            // 先执行原始方法
            result = original.apply(this, args);
        }
        // 手动触发 length 的依赖
        trigger(this, 'length');
        // 对于 push/unshift/splice，还需要触发新增索引的依赖
        if (['push', 'unshift', 'splice'].includes(method)) {
            const len = this.length;
            const depsMap = targetMap.get(this);
            if (depsMap) {
                for (let i = 0; i < args.length; i++) {
                    const dep = depsMap.get(String(len - args.length + i));
                    if (dep) {
                        dep.forEach(effectFn => effectFn());
                    }
                }
            }
        }
        return result;
    };
});

// --- reactive 实现 ---
function createReactiveObject(target, shallow = false) {
    if (!isObject(target)) {
        console.warn(`reactive() 需要接收一个对象，收到的是: ${typeof target}`);
        return target;
    }
    return new Proxy(target, {
        get(obj, key, receiver) {
            // 数组特殊处理：拦截 mutation 方法
            if (Array.isArray(obj) && arrayInstrumentations[key]) {
                return arrayInstrumentations[key];
            }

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

// --- nextTick & 异步更新队列 ---
// 核心思路：数据变化时不立即更新 DOM，而是把更新任务推入队列，
// 在当前同步代码执行完毕后（微任务阶段）统一刷新。
// 这样同一个 tick 内多次修改数据，DOM 只更新一次。

const queue = new Set();       // 用 Set 去重，同一个 effect 只入队一次
let isFlushing = false;        // 是否正在刷新队列
let isFlushPending = false;    // 是否已经安排了刷新（微任务已入队）

const resolvedPromise = Promise.resolve();

export function nextTick(fn) {
    // 返回一个 Promise，在当前队列刷新完毕后执行 fn
    return fn ? resolvedPromise.then(fn) : resolvedPromise;
}

function flushJobs() {
    isFlushPending = false;
    isFlushing = true;
    // 执行队列中的所有任务
    queue.forEach(job => job());
    queue.clear();
    isFlushing = false;
}

export function queueJob(job) {
    queue.add(job);  // Set 自动去重
    if (!isFlushPending) {
        isFlushPending = true;
        // 将刷新推迟到微任务阶段
        resolvedPromise.then(flushJobs);
    }
}

export function effect(fn, options = {}) {
    const _effect = function() {
        activeEffect = _effect;
        fn();
        activeEffect = null;
    };
    // 如果提供了 scheduler，依赖变化时调用 scheduler 而不是直接执行 effect
    if (options.scheduler) {
        _effect._scheduler = options.scheduler;
    }
    _effect();
    return _effect;
}

// --- computed 实现 ---
// computed 是一个惰性的、带缓存的派生值
// 1. 惰性：不读取 .value 就不会计算
// 2. 缓存：依赖没变时，多次读取 .value 只计算一次
// 3. 可追踪：computed 的 .value 本身也能被 effect 追踪
class ComputedRefImpl {
    constructor(getter) {
        this._getter = getter;
        this._value = undefined;
        this._dirty = true;       // dirty 为 true 表示需要重新计算
        this.__v_isRef = true;

        // 内部 effect：当依赖变化时，不立即重算，而是把 dirty 标记为 true
        // 同时触发依赖了这个 computed 的外层 effect
        const self = this;
        this._effect = function() {
            activeEffect = self._effect;
            self._getter();         // 执行 getter 以收集依赖
            activeEffect = null;
        };

        // 用一个 scheduler 思路：依赖变化时只标脏 + 通知，不立即求值
        // 这里我们通过重写 _effect 的触发逻辑来实现
        this._effect._isComputed = true;
        this._effect._scheduler = () => {
            if (!self._dirty) {
                self._dirty = true;
                // 通知依赖了这个 computed 的 effect
                trigger(self, 'value');
            }
        };

        // 首次运行 effect 以建立依赖关系
        this._effect();
    }

    get value() {
        // 让外层 effect 追踪这个 computed
        track(this, 'value');
        // 只有 dirty 时才重新计算
        if (this._dirty) {
            this._dirty = false;
            // 重新执行 getter 得到新值
            const prevEffect = activeEffect;
            activeEffect = this._effect;
            this._value = this._getter();
            activeEffect = prevEffect;
        }
        return this._value;
    }
}

export function computed(getter) {
    return new ComputedRefImpl(getter);
}

// --- watchEffect 实现 ---
// 立即执行传入的函数，并在其依赖变化时重新执行
// 返回一个 stop 函数，调用后停止监听
export function watchEffect(fn) {
    let active = true;
    const _effect = function() {
        if (!active) return;
        activeEffect = _effect;
        fn();
        activeEffect = null;
    };
    _effect();

    // 返回 stop 函数
    return () => { active = false; };
}

// --- watch 实现 ---
// watch(source, callback, options?)
// source 可以是：ref、reactive 对象、或 getter 函数
// callback 接收 (newValue, oldValue)
// options: { immediate?: boolean, deep?: boolean }
function traverse(value, seen = new Set()) {
    // 递归访问对象的所有属性，触发 track 收集依赖（用于 deep watch）
    if (!isObject(value) || seen.has(value)) return value;
    seen.add(value);
    for (const key in value) {
        traverse(value[key], seen);
    }
    return value;
}

export function watch(source, cb, options = {}) {
    let getter;

    // 判断 source 类型，统一转为 getter 函数
    if (typeof source === 'function') {
        // watch(() => state.count, cb)
        getter = source;
    } else if (source && source.__v_isRef) {
        // watch(refVal, cb)
        getter = () => source.value;
    } else if (isObject(source)) {
        // watch(reactiveObj, cb) — 默认 deep
        getter = () => traverse(source);
        if (options.deep === undefined) options.deep = true;
    } else {
        getter = () => source;
    }

    // 如果显式 deep，包装 getter
    if (options.deep && typeof source === 'function') {
        const originalGetter = getter;
        getter = () => traverse(originalGetter());
    }

    let oldValue;
    let active = true;

    const _effect = function() {
        if (!active) return;
        activeEffect = _effect;
        const newValue = getter();
        activeEffect = null;
        return newValue;
    };

    // 当依赖变化时，执行 callback
    _effect._scheduler = () => {
        if (!active) return;
        const newValue = _effect();
        cb(newValue, oldValue);
        oldValue = newValue;
    };

    // 首次运行收集依赖
    if (options.immediate) {
        // immediate: 立即执行一次 callback
        const newValue = _effect();
        cb(newValue, undefined);
        oldValue = newValue;
    } else {
        oldValue = _effect();
    }

    // 返回 stop 函数
    return () => { active = false; };
}
