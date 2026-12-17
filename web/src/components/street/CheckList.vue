<script setup>
// What to check before you send it, one thing at a time. The open one shows your own line beside what became
// of it, and you keep it, put yours back or cut it. (On a phone the papers show this under each line.)
defineProps({
  checks: { type: Array, required: true },
  open: { type: Number, default: null }, // the number of the open one
  acts: { type: Function, required: true }, // (check) => [{ text, act }]
  busy: { type: Boolean, default: false },
});
defineEmits(['show']);
</script>

<template>
  <ol class="card-checks">
    <li v-for="c in checks" :key="`${c.n} ${c.line}`" :class="{ 'is-open': c.n === open }">
      <button type="button" class="check" :aria-expanded="c.n === open" @click="$emit('show', c.n)"><i class="num">{{ c.n }}</i><span><b>{{ c.title }}</b> {{ c.text }}</span></button>
      <div v-if="c.n === open" class="check-open">
        <p v-if="c.mine" class="check-mine"><b>Your own line</b>{{ c.mine }}</p>
        <p class="check-acts"><button v-for="a in acts(c)" :key="a.text" type="button" class="chip" :disabled="busy" @click="a.act">{{ a.text }}</button></p>
      </div>
    </li>
  </ol>
</template>
