const test = require('node:test')
const assert = require('node:assert')
const { camelotCompatible } = require('../mix-plan')

test('tonos compatibles (Camelot)', () => {
  for (const [a, b] of [['8A', '8A'], ['8A', '9A'], ['8A', '7A'], ['8A', '8B'], ['12B', '1B'], ['1A', '12A']]) assert.ok(camelotCompatible(a, b), a + ' ' + b)
  for (const [a, b] of [['8A', '10A'], ['8A', '9B'], ['3B', '8B']]) assert.ok(!camelotCompatible(a, b), a + ' ' + b)
})
