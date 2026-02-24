// 数组响应式测试

import { reactive, effect, ref, pauseTracking, enableTracking } from "../src/reactivity.js";

console.log("=== 数组 Push 测试 ===");

// 测试1: push 应该触发 effect
console.log("\n--- 测试1: push 触发 effect ---");
const arr1 = reactive([1, 2, 3]);
let runCount1 = 0;

effect(() => {
  console.log("effect 执行:", arr1.length);
  runCount1++;
});

console.log("初始 effect 执行次数:", runCount1); // 1次
arr1.push(4);
console.log("push 后 effect 执行次数:", runCount1); // 应该是2次

// 测试2: push 新元素后，访问新元素应触发 effect
console.log("\n--- 测试2: push 后访问新索引触发 effect ---");
const arr2 = reactive([]);
let runCount2 = 0;

effect(() => {
  console.log("effect 执行, arr2[0]:", arr2[0]);
  runCount2++;
});

console.log("初始 effect 执行次数:", runCount2); // 1次
arr2.push(100);
console.log("push 后 effect 执行次数:", runCount2); // 应该是2次（length变化）
console.log("访问 arr2[0]:", arr2[0]); // 访问新元素也会触发

// 测试3: 连续 push 多个元素
console.log("\n--- 测试3: 连续 push ---");
const arr3 = reactive([]);
let runCount3 = 0;

effect(() => {
  console.log("effect 执行, length:", arr3.length);
  runCount3++;
});

console.log("初始执行次数:", runCount3); // 1
arr3.push(1);
console.log("push(1) 后次数:", runCount3); // 2
arr3.push(2);
console.log("push(2) 后次数:", runCount3); // 3
arr3.push(3);
console.log("push(3) 后次数:", runCount3); // 4

// 测试4: push 触发多个 effect
console.log("\n--- 测试4: push 触发多个 effect ---");
const arr4 = reactive([1]);
let effect1Count = 0;
let effect2Count = 0;

effect(() => {
  console.log("effect1, length:", arr4.length);
  effect1Count++;
});

effect(() => {
  console.log("effect2, arr4[0]:", arr4[0]);
  effect2Count++;
});

console.log("初始 - effect1:", effect1Count, "effect2:", effect2Count);
arr4.push(2);
console.log("push 后 - effect1:", effect1Count, "effect2:", effect2Count);

console.log("\n=== 所有测试完成 ===");

// 测试5: 使用 pauseTracking 避免 push 触发无限循环
console.log("\n--- 测试5: pauseTracking 避免无限循环 ---");
const arr5 = ref([]);

effect(() => {
  arr5.value.push(1);
  console.log("effect 执行, length:", arr5.value.length);
});

console.log("测试5 完成，不会无限循环");

// 测试6: 其他数组 mutation 方法也应避免无限循环
console.log("\n--- 测试6: 其他 mutation 方法避免无限循环 ---");
const arr6 = ref([1, 2, 3]);
const mutations = [
  () => arr6.value.pop(),
  () => arr6.value.shift(),
  () => arr6.value.unshift(0),
  () => arr6.value.splice(1, 1, 9),
  () => arr6.value.sort((a, b) => a - b),
  () => arr6.value.reverse(),
];

mutations.forEach((mutate, index) => {
  let runCount = 0;
  effect(() => {
    mutate();
    runCount++;
  });
  console.log(`mutation ${index + 1} 完成, effect 执行次数:`, runCount);
});
