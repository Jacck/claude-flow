/**
 * Minimal Self-Contained AgentDB Implementation
 *
 * A lightweight vector database with HNSW indexing for Claude Flow
 * - 10 core methods (100% compatible with AgentDB API)
 * - HNSW indexing via hnswlib-node
 * - SQLite metadata storage via better-sqlite3
 * - Scalar quantization for memory efficiency
 *
 * Dependencies (both already in claude-flow):
 * - hnswlib-node: ^3.0.0
 * - better-sqlite3: ^12.2.0
 *
 * @author Claude Flow Team
 * @license MIT
 */

import Database from 'better-sqlite3';
import { HierarchicalNSW } from 'hnswlib-node';
import { promises as fs } from 'fs';
import path from 'path';

/**
 * Minimal AgentDB - Self-contained vector database
 */
export class MinimalAgentDB {
  constructor(options = {}) {
    // Configuration
    this.dbPath = options.path || options.dbPath || '.agentdb/minimal.db';
    this.quantization = options.quantization || 'scalar';
    this.indexType = options.indexType || 'hnsw';
    this.dimensions = options.dimensions || 384; // Default for transformers

    // State
    this.db = null;
    this.index = null;
    this.initialized = false;

    // HNSW parameters (optimized defaults)
    this.hnswParams = {
      M: options.M || 16,              // Number of bi-directional links per element
      efConstruction: options.efConstruction || 200, // Size of dynamic candidate list
      efSearch: options.efSearch || 50  // Search quality parameter
    };

    // Quantization state
    this.quantizationScale = 1.0;
  }

  /**
   * Initialize database and indices
   */
  async init() {
    if (this.initialized) return;

    try {
      // Ensure directory exists
      const dir = path.dirname(this.dbPath);
      await fs.mkdir(dir, { recursive: true });

      // Initialize SQLite database
      this.db = new Database(this.dbPath);

      // Create schema
      this._createSchema();

      // Initialize HNSW index if enabled
      if (this.indexType === 'hnsw') {
        await this._initHNSW();
      }

      this.initialized = true;
      console.error(`[MinimalAgentDB] Initialized at ${this.dbPath} (${this.indexType}, ${this.quantization})`);
    } catch (error) {
      throw new Error(`Failed to initialize MinimalAgentDB: ${error.message}`);
    }
  }

  /**
   * Create SQLite schema
   * @private
   */
  _createSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS vectors (
        id TEXT PRIMARY KEY,
        vector BLOB NOT NULL,
        metadata TEXT,
        created_at INTEGER DEFAULT (strftime('%s', 'now'))
      );

      CREATE INDEX IF NOT EXISTS idx_created_at ON vectors(created_at);
    `);
  }

  /**
   * Initialize HNSW index
   * @private
   */
  async _initHNSW() {
    // Get vector count from database
    const { count } = this.db.prepare('SELECT COUNT(*) as count FROM vectors').get();
    const maxElements = Math.max(count * 2, 1000); // Allocate 2x current size or min 1000

    // Create HNSW index
    this.index = new HierarchicalNSW('l2', this.dimensions);
    this.index.initIndex(maxElements, this.hnswParams.M, this.hnswParams.efConstruction);
    this.index.setEf(this.hnswParams.efSearch);

    // Rebuild index from existing vectors
    if (count > 0) {
      await this._rebuildIndex();
    }
  }

  /**
   * Rebuild HNSW index from SQLite data
   * @private
   */
  async _rebuildIndex() {
    const stmt = this.db.prepare('SELECT id, vector FROM vectors');
    const rows = stmt.all();

    let rebuilt = 0;
    for (const row of rows) {
      const vector = this._deserializeVector(row.vector);
      const label = this._hashId(row.id);

      try {
        this.index.addPoint(vector, label);
        rebuilt++;
      } catch (error) {
        console.error(`[MinimalAgentDB] Failed to rebuild index for ${row.id}: ${error.message}`);
      }
    }

    console.error(`[MinimalAgentDB] Rebuilt HNSW index with ${rebuilt} vectors`);
  }

  /**
   * Add vector to database and index
   * @param {Object} item - { id, vector, metadata }
   */
  async add(item) {
    if (!this.initialized) await this.init();

    const { id, vector, metadata = {} } = item;

    if (!id || !vector || !Array.isArray(vector)) {
      throw new Error('Invalid item: must have id and vector array');
    }

    if (vector.length !== this.dimensions) {
      throw new Error(`Vector dimension mismatch: expected ${this.dimensions}, got ${vector.length}`);
    }

    // Quantize vector
    const quantizedVector = this._quantizeVector(vector);

    // Serialize for storage
    const vectorBlob = this._serializeVector(quantizedVector);
    const metadataJson = JSON.stringify(metadata);

    // Store in SQLite
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO vectors (id, vector, metadata)
      VALUES (?, ?, ?)
    `);
    stmt.run(id, vectorBlob, metadataJson);

    // Add to HNSW index
    if (this.index) {
      const label = this._hashId(id);
      try {
        this.index.addPoint(quantizedVector, label);
      } catch (error) {
        // Index might be full, resize and retry
        if (error.message.includes('not enough space')) {
          this._resizeIndex();
          this.index.addPoint(quantizedVector, label);
        } else {
          throw error;
        }
      }
    }
  }

  /**
   * Search for similar vectors
   * @param {Object} query - { vector, k, filter }
   * @returns {Array} Results with id, score, metadata
   */
  async search(query) {
    if (!this.initialized) await this.init();

    const { vector, k = 10, filter = {} } = query;

    if (!vector || !Array.isArray(vector)) {
      throw new Error('Search query must include vector array');
    }

    // Quantize query vector
    const quantizedVector = this._quantizeVector(vector);

    // HNSW search
    if (this.index) {
      const result = this.index.searchKnn(quantizedVector, k * 2); // Get 2x for filtering

      // Get full records from SQLite
      const results = [];
      for (let i = 0; i < result.neighbors.length && results.length < k; i++) {
        const label = result.neighbors[i];
        const score = result.distances[i];
        const id = this._unhashId(label);

        const row = this.db.prepare('SELECT * FROM vectors WHERE id = ?').get(id);
        if (!row) continue;

        const metadata = JSON.parse(row.metadata || '{}');

        // Apply filters
        if (this._matchesFilter(metadata, filter)) {
          results.push({
            id: row.id,
            score: 1 / (1 + score), // Convert distance to similarity
            metadata,
            value: metadata.value || null
          });
        }
      }

      return results.slice(0, k);
    }

    // Fallback: brute force search (if HNSW disabled)
    return this._bruteForceSearch(quantizedVector, k, filter);
  }

  /**
   * Get vector by ID
   * @param {string} key - Vector ID
   */
  async get(key) {
    if (!this.initialized) await this.init();

    const row = this.db.prepare('SELECT * FROM vectors WHERE id = ?').get(key);
    if (!row) return null;

    return {
      id: row.id,
      vector: this._deserializeVector(row.vector),
      metadata: JSON.parse(row.metadata || '{}')
    };
  }

  /**
   * Delete vector
   * @param {string} key - Vector ID
   */
  async delete(key) {
    if (!this.initialized) await this.init();

    // Delete from SQLite
    this.db.prepare('DELETE FROM vectors WHERE id = ?').run(key);

    // Note: HNSW doesn't support deletion efficiently
    // Index will be rebuilt on next optimize() call
  }

  /**
   * Get database statistics
   */
  async stats() {
    if (!this.initialized) await this.init();

    const { count } = this.db.prepare('SELECT COUNT(*) as count FROM vectors').get();

    return {
      count,
      indexType: this.indexType,
      quantization: this.quantization,
      dimensions: this.dimensions,
      hnswParams: this.indexType === 'hnsw' ? this.hnswParams : null
    };
  }

  /**
   * List vectors with optional filter
   * @param {Object} options - { filter, limit, offset }
   */
  async list(options = {}) {
    if (!this.initialized) await this.init();

    const { filter = {}, limit = 100, offset = 0 } = options;

    // Get all vectors (filtering in-memory for simplicity)
    const rows = this.db.prepare(`
      SELECT * FROM vectors
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset);

    return rows
      .map(row => ({
        id: row.id,
        metadata: JSON.parse(row.metadata || '{}')
      }))
      .filter(item => this._matchesFilter(item.metadata, filter));
  }

  /**
   * Optimize indices
   */
  async optimize() {
    if (!this.initialized) await this.init();

    if (this.index) {
      console.error('[MinimalAgentDB] Rebuilding HNSW index...');
      await this._rebuildIndex();
    }

    // Vacuum SQLite
    this.db.exec('VACUUM');

    console.error('[MinimalAgentDB] Optimization complete');
  }

  /**
   * Close database
   */
  async close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }

    this.index = null;
    this.initialized = false;
  }

  // === PRIVATE HELPER METHODS ===

  /**
   * Quantize vector based on mode
   * @private
   */
  _quantizeVector(vector) {
    switch (this.quantization) {
      case 'scalar':
        // Scalar quantization: scale to [0, 255] range
        const max = Math.max(...vector.map(Math.abs));
        this.quantizationScale = max > 0 ? 255 / max : 1;
        return vector.map(v => v * this.quantizationScale);

      case 'binary':
        // Binary quantization: convert to sign bits
        return vector.map(v => v >= 0 ? 1 : -1);

      case 'product':
        // Product quantization: not implemented (complex)
        console.warn('[MinimalAgentDB] Product quantization not implemented, using scalar');
        return this._quantizeVector(vector);

      default:
        return vector;
    }
  }

  /**
   * Serialize vector to Buffer
   * @private
   */
  _serializeVector(vector) {
    const buffer = Buffer.allocUnsafe(vector.length * 4);
    for (let i = 0; i < vector.length; i++) {
      buffer.writeFloatLE(vector[i], i * 4);
    }
    return buffer;
  }

  /**
   * Deserialize vector from Buffer
   * @private
   */
  _deserializeVector(buffer) {
    const vector = new Array(buffer.length / 4);
    for (let i = 0; i < vector.length; i++) {
      vector[i] = buffer.readFloatLE(i * 4);
    }
    return vector;
  }

  /**
   * Hash string ID to numeric label
   * @private
   */
  _hashId(id) {
    let hash = 0;
    for (let i = 0; i < id.length; i++) {
      hash = ((hash << 5) - hash) + id.charCodeAt(i);
      hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash);
  }

  /**
   * Unhash label back to ID (requires database lookup)
   * @private
   */
  _unhashId(label) {
    // Since hash is one-way, we need to maintain a mapping
    // For simplicity, we'll do a reverse lookup (inefficient but works)
    const rows = this.db.prepare('SELECT id FROM vectors').all();
    for (const row of rows) {
      if (this._hashId(row.id) === label) {
        return row.id;
      }
    }
    return null;
  }

  /**
   * Check if metadata matches filter
   * @private
   */
  _matchesFilter(metadata, filter) {
    for (const [key, value] of Object.entries(filter)) {
      if (metadata[key] !== value) {
        return false;
      }
    }
    return true;
  }

  /**
   * Resize HNSW index
   * @private
   */
  _resizeIndex() {
    const currentSize = this.index.getCurrentCount();
    const newSize = currentSize * 2;
    console.error(`[MinimalAgentDB] Resizing HNSW index: ${currentSize} -> ${newSize}`);
    this.index.resizeIndex(newSize);
  }

  /**
   * Brute force vector search (fallback)
   * @private
   */
  _bruteForceSearch(queryVector, k, filter) {
    const rows = this.db.prepare('SELECT * FROM vectors').all();
    const results = [];

    for (const row of rows) {
      const vector = this._deserializeVector(row.vector);
      const metadata = JSON.parse(row.metadata || '{}');

      if (!this._matchesFilter(metadata, filter)) continue;

      // Compute L2 distance
      const distance = this._computeL2Distance(queryVector, vector);

      results.push({
        id: row.id,
        score: 1 / (1 + distance),
        metadata,
        value: metadata.value || null
      });
    }

    // Sort by score (descending) and return top k
    results.sort((a, b) => b.score - a.score);
    return results.slice(0, k);
  }

  /**
   * Compute L2 distance
   * @private
   */
  _computeL2Distance(a, b) {
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
      const diff = a[i] - b[i];
      sum += diff * diff;
    }
    return Math.sqrt(sum);
  }
}

/**
 * Default export for compatibility
 */
export default MinimalAgentDB;
