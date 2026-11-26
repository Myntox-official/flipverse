import assert from 'node:assert';
import {
  generatePublicationSummary,
  askPublicationQuestion,
  isCloudflareAIConfigured,
  parseContextPages,
  generateHeuristicSummary,
  askHeuristicQuestion
} from '../src/services/ai/aiService.js';

console.log('🧪 Starting Cloudflare Workers AI Service tests...');

// Test 1: Configuration check
console.log('Test 1: isCloudflareAIConfigured');
const isConfigured = isCloudflareAIConfigured();
assert(typeof isConfigured === 'boolean', 'isCloudflareAIConfigured should return boolean');
console.log(`  -> Currently configured: ${isConfigured}`);

// Test 2: parseContextPages
console.log('Test 2: parseContextPages parsing markers');
const sampleMultiPageContext = `
--- Page 1 ---
Annual Architecture & Design Journal 2026.
Sustainable Urban Living and Micro-Apartment Innovations.
Welcome to this annual edition featuring modern architectural designs.

--- Page 2 ---
Solar Panels and Net-Zero Energy Storage.
We explore next-generation photovoltaic cells integrated into building facades.
Battery storage systems allow 24-hour renewable power for high-density living complexes.

--- Page 3 ---
Vertical Gardens and Hydroponics.
Indoor vertical agriculture reduces urban heat islands and supplies fresh organic produce.
Modular vertical green walls can be installed on residential balconies.
`;

const pages = parseContextPages(sampleMultiPageContext);
assert.strictEqual(pages.length, 3, 'Should parse exactly 3 pages');
assert.strictEqual(pages[0].pageNumber, 1, 'First page should be 1');
assert.strictEqual(pages[1].pageNumber, 2, 'Second page should be 2');
assert.strictEqual(pages[2].pageNumber, 3, 'Third page should be 3');
assert(pages[1].text.includes('Solar Panels'), 'Page 2 should contain solar panel content');
console.log('  -> parseContextPages verified successfully');

// Test 3: generatePublicationSummary (Heuristic & Fallback)
console.log('Test 3: generatePublicationSummary structure and output');
async function testSummary() {
  const result = await generatePublicationSummary(sampleMultiPageContext);
  assert(typeof result.summary === 'string', 'Summary must be a string');
  assert(result.summary.length > 20, 'Summary should have substantial content');
  assert(Array.isArray(result.keyTakeaways), 'keyTakeaways must be an array');
  assert(result.keyTakeaways.length >= 2, 'Should have at least 2 key takeaways');
  assert(typeof result.readingTimeMinutes === 'number', 'readingTimeMinutes must be a number');
  assert(result.readingTimeMinutes >= 1, 'readingTimeMinutes must be at least 1');

  console.log('  -> Summary generated:');
  console.log(`     "${result.summary.slice(0, 100)}..."`);
  console.log(`  -> Reading time: ${result.readingTimeMinutes} min`);
  console.log(`  -> Takeaways count: ${result.keyTakeaways.length}`);
}

// Test 4: askPublicationQuestion (Heuristic Q&A)
console.log('Test 4: askPublicationQuestion targeted search & citations');
async function testQA() {
  // Query 1: Solar / Net-Zero energy (should point to Page 2)
  const q1 = await askPublicationQuestion(sampleMultiPageContext, 'How do solar panels and battery storage work?');
  assert(typeof q1.answer === 'string', 'Answer must be a string');
  assert(Array.isArray(q1.relevantPages), 'relevantPages must be an array');
  assert(q1.relevantPages.includes(2), 'Should identify Page 2 as relevant for solar panels');
  console.log(`  -> Q1 (Solar): Pages cited: ${JSON.stringify(q1.relevantPages)}`);

  // Query 2: Vertical gardens (should point to Page 3)
  const q2 = await askPublicationQuestion(sampleMultiPageContext, 'What are the benefits of vertical gardens and hydroponics?');
  assert(q2.relevantPages.includes(3), 'Should identify Page 3 as relevant for vertical gardens');
  console.log(`  -> Q2 (Vertical Gardens): Pages cited: ${JSON.stringify(q2.relevantPages)}`);

  // Query 3: Overview question
  const q3 = await askPublicationQuestion(sampleMultiPageContext, 'What is this publication about?');
  assert(q3.answer.length > 20, 'Overview answer should be descriptive');
  assert(q3.relevantPages.length > 0, 'Overview should cite introductory pages');
  console.log(`  -> Q3 (Overview): Answer received with pages: ${JSON.stringify(q3.relevantPages)}`);

  // Query 4: Unrelated question
  const q4 = await askPublicationQuestion(sampleMultiPageContext, 'Quantum computing algorithms in cryptography');
  assert(q4.relevantPages.length === 0, 'Unrelated query should have empty relevant pages');
  console.log('  -> Q4 (Unrelated): Handled gracefully without false matches');
}

// Test 5: Empty & Edge Cases
console.log('Test 5: Edge cases handling');
async function testEdgeCases() {
  const emptySummary = await generatePublicationSummary('');
  assert(emptySummary.readingTimeMinutes === 1, 'Empty text gives 1 min reading time');
  assert(emptySummary.summary.length > 0, 'Empty text gives fallback summary');

  const emptyQA = await askPublicationQuestion('', '');
  assert(emptyQA.relevantPages.length === 0, 'Empty QA gives empty relevantPages');
}

async function runAll() {
  await testSummary();
  await testQA();
  await testEdgeCases();
  console.log('✅ All Cloudflare Workers AI Service tests passed successfully!');
}

runAll().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
