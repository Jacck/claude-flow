/**
 * Example Usage of Self-Contained MinimalAgentDB
 *
 * Demonstrates core functionality:
 * - Initialization
 * - Adding vectors
 * - Searching
 * - Listing and filtering
 * - Statistics and optimization
 */

import MinimalAgentDB from './index.js';

async function example() {
  console.log('=== Minimal AgentDB Example ===\n');

  // 1. Initialize database
  console.log('1. Initializing database...');
  const db = new MinimalAgentDB({
    path: '.agentdb/example.db',
    indexType: 'hnsw',
    quantization: 'scalar',
    dimensions: 8 // Small for example
  });

  await db.init();
  console.log('✓ Database initialized\n');

  // 2. Add some vectors
  console.log('2. Adding vectors...');

  await db.add({
    id: 'doc1',
    vector: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8],
    metadata: {
      content: 'Machine learning tutorial',
      category: 'education',
      domain: 'ml'
    }
  });

  await db.add({
    id: 'doc2',
    vector: [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
    metadata: {
      content: 'Deep learning basics',
      category: 'education',
      domain: 'ml'
    }
  });

  await db.add({
    id: 'doc3',
    vector: [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2],
    metadata: {
      content: 'Web development guide',
      category: 'education',
      domain: 'web'
    }
  });

  console.log('✓ Added 3 vectors\n');

  // 3. Search for similar vectors
  console.log('3. Searching for similar vectors...');
  const queryVector = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85];

  const results = await db.search({
    vector: queryVector,
    k: 2
  });

  console.log('Search results:');
  results.forEach((result, i) => {
    console.log(`  ${i + 1}. ${result.id} (similarity: ${result.score.toFixed(4)})`);
    console.log(`     Content: ${result.metadata.content}`);
  });
  console.log('');

  // 4. Search with filter
  console.log('4. Searching with filter (domain: ml)...');
  const filteredResults = await db.search({
    vector: queryVector,
    k: 10,
    filter: { domain: 'ml' }
  });

  console.log('Filtered results:');
  filteredResults.forEach((result, i) => {
    console.log(`  ${i + 1}. ${result.id} - ${result.metadata.content}`);
  });
  console.log('');

  // 5. Get specific vector
  console.log('5. Getting specific vector...');
  const doc2 = await db.get('doc2');
  console.log(`Retrieved: ${doc2.id}`);
  console.log(`Content: ${doc2.metadata.content}`);
  console.log(`Vector: [${doc2.vector.slice(0, 4).map(v => v.toFixed(2)).join(', ')}, ...]`);
  console.log('');

  // 6. List all vectors
  console.log('6. Listing all vectors...');
  const allVectors = await db.list();
  console.log(`Total vectors: ${allVectors.length}`);
  allVectors.forEach(item => {
    console.log(`  - ${item.id}: ${item.metadata.content}`);
  });
  console.log('');

  // 7. Get statistics
  console.log('7. Database statistics...');
  const stats = await db.stats();
  console.log(`  Vectors: ${stats.count}`);
  console.log(`  Index Type: ${stats.indexType}`);
  console.log(`  Quantization: ${stats.quantization}`);
  console.log(`  Dimensions: ${stats.dimensions}`);
  console.log('');

  // 8. Delete a vector
  console.log('8. Deleting a vector...');
  await db.delete('doc3');
  const statsAfterDelete = await db.stats();
  console.log(`✓ Deleted doc3. Remaining vectors: ${statsAfterDelete.count}\n`);

  // 9. Optimize database
  console.log('9. Optimizing database...');
  await db.optimize();
  console.log('✓ Database optimized\n');

  // 10. Close database
  console.log('10. Closing database...');
  await db.close();
  console.log('✓ Database closed\n');

  console.log('=== Example Complete ===');
}

// Run example
example().catch(error => {
  console.error('Example failed:', error);
  process.exit(1);
});
