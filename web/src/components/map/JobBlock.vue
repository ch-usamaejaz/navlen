<script setup>
// One job on the map. In the streets you pass it is a card that says what matters there; where there are
// many it is only the logo. A better match stands taller.
import { computed } from 'vue';
import { companyName, isGone, payText, postingText, shortPlace, visaIsFine, visaText } from '../../format.js';
import { standingText } from '../../route.js';
import { useAppStore } from '../../stores/app.js';
import { useJobsStore } from '../../stores/jobs.js';
import { usePipelineStore } from '../../stores/pipeline.js';
import { useRouteStore } from '../../stores/route.js';
import CompanyLogo from '../CompanyLogo.vue';
import NavIcon from '../NavIcon.vue';

const props = defineProps({
  card: { type: Object, required: true },
  shape: { type: String, required: true }, // card, small, tile or big
});

const app = useAppStore();
const jobs = useJobsStore();
const pipeline = usePipelineStore();
const route = useRouteStore();

const isTile = computed(() => props.shape === 'tile' || props.shape === 'big');
const building = computed(() => pipeline.building.has(props.card.id));
const address = computed(() => `#${app.view === 'activity' ? 'today' : app.view}/${props.card.id}`);

const gone = computed(() => isGone(props.card));
/** The one thing worth knowing where it stands. Before you apply that is a doubt about the posting, the visa, or what it pays. */
const line = computed(() => {
  const standing = standingText(props.card, route.now);
  if (standing) return { text: standing };
  const posting = postingText(props.card);
  if (posting) return { text: posting };
  const visa = visaText(props.card);
  return visa ? { text: visa, look: visaIsFine(props.card) ? 'is-fine' : 'is-plain' } : { text: payText(props.card.pay), look: 'is-plain' };
});
const height = computed(() => {
  const s = props.card.score ?? 0;
  if (props.shape === 'big') return 5;
  if (props.shape === 'tile') return s >= 70 && props.card.column !== 'closed' ? 3 : 2;
  const tall = s >= 90 ? 7 : s >= 85 ? 6 : s >= 80 ? 5 : s >= 75 ? 4 : 3;
  return props.shape === 'small' ? tall - 1 : tall;
});
/** A tile has only a logo, so this says what it stands for. */
const spoken = computed(() => [`${props.card.title} at ${companyName(props.card)}`, shortPlace(props.card), line.value.text, props.card.score != null && `scored ${props.card.score}`].filter(Boolean).join(', '));

function drag(e) {
  e.dataTransfer.setData('text/plain', String(props.card.id));
  e.dataTransfer.effectAllowed = 'move';
  e.currentTarget.classList.add('is-dragged');
}
</script>

<template>
  <a class="block" :class="[gone ? 'is-gone' : `tall-${height}`, { 'is-tile': isTile, 'is-small': shape === 'small', 'is-building': building, 'is-picked': app.jobId === card.id, 'is-off': jobs.lit && !jobs.lit.has(card.id) }]"
    :href="address" :data-id="card.id" :aria-label="isTile ? spoken : undefined" :aria-current="app.jobId === card.id || undefined" :aria-busy="building || undefined"
    :draggable="!building" @dragstart="drag" @dragend="$event.currentTarget.classList.remove('is-dragged')">
    <CompanyLogo v-if="isTile" :job="card" />
    <span v-else-if="shape === 'small'" class="block-top">
      <CompanyLogo :job="card" />
      <span><b>{{ companyName(card) }}</b><span class="block-end"><span class="block-line">{{ line.text }}</span><span class="block-score"><span class="sr">scored </span>{{ card.score }}</span></span></span>
    </span>
    <template v-else>
      <span class="block-top"><CompanyLogo :job="card" /><b>{{ companyName(card) }}</b></span>
      <span class="block-text"><span>{{ card.title }}</span><span>{{ shortPlace(card) }}</span></span>
      <span class="block-end">
        <span class="block-line" :class="line.look"><NavIcon v-if="line.look === 'is-fine'" name="tick" :size="14" style="color: var(--route)" />{{ line.text }}</span>
        <span class="block-score"><span class="sr">scored </span>{{ card.score }}</span>
      </span>
    </template>
  </a>
</template>
