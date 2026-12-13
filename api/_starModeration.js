import {
  RegExpMatcher,
  englishDataset,
  englishRecommendedTransformers,
} from 'obscenity'

export const MAX_STAR_MESSAGE_LENGTH = 50

const matcher = new RegExpMatcher({
  ...englishDataset.build(),
  ...englishRecommendedTransformers,
})

// The recommended obscenity transformers leave out skipNonAlphabeticTransformer,
// so the matcher misses a word written with spaces or dots between its letters.
// collapseObfuscationRuns joins each run of fragments of at most this many
// characters, and the joined text is checked too. Ordinary sentences rarely
// contain a run of such short words that spells a blocked word.
const MAX_OBFUSCATION_FRAGMENT = 2

function collapseObfuscationRuns(message) {
  const tokens = message.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const result = []
  let run = []

  const flushRun = () => {
    if (run.length >= 2) result.push(run.join(''))
    else result.push(...run)
    run = []
  }

  for (const token of tokens) {
    if ([...token].length <= MAX_OBFUSCATION_FRAGMENT) {
      run.push(token)
    } else {
      flushRun()
      result.push(token)
    }
  }
  flushRun()

  return result.join(' ')
}

export function isAllowedStarMessage(message) {
  if (matcher.hasMatch(message)) return false

  const collapsed = collapseObfuscationRuns(message)
  if (collapsed !== message && matcher.hasMatch(collapsed)) return false

  return true
}
