/**
 * AgentDB Backend - Self-Contained Version
 *
 * Uses the minimal self-contained AgentDB implementation
 * No external npm package dependency required
 *
 * Provides same API as external AgentDB backend for drop-in compatibility
 */

import MinimalAgentDB from '../minimal-agentdb/index.js';

export class AgentDBBackend {
  constructor(options = {}) {
    this.dbPath = options.dbPath || '.agentdb/claude-flow.db';
    this.quantization = options.quantization || 'scalar';
    this.enableHNSW = options.enableHNSW !== false;
    this.dimensions = options.dimensions || 384;
    this.db = null;
    this.initialized = false;
  }

  async initialize() {
    try {
      // Initialize self-contained MinimalAgentDB
      this.db = new MinimalAgentDB({
        path: this.dbPath,
        quantization: this.quantization,
        indexType: this.enableHNSW ? 'hnsw' : 'flat',
        dimensions: this.dimensions
      });

      await this.db.init();
      this.initialized = true;

      console.error(
        `[${new Date().toISOString()}] INFO [agentdb-backend] Self-contained AgentDB initialized at ${this.dbPath}`
      );
      console.error(
        `[${new Date().toISOString()}] INFO [agentdb-backend] Quantization: ${this.quantization}, HNSW: ${this.enableHNSW}`
      );
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] ERROR [agentdb-backend] Failed to initialize AgentDB: ${error.message}`
      );
      throw new Error(`AgentDB initialization failed: ${error.message}`);
    }
  }

  /**
   * Store a vector with metadata
   * @param {string} key - Unique identifier
   * @param {Array<number>} embedding - Vector embedding
   * @param {Object} metadata - Associated metadata
   * @returns {Promise<void>}
   */
  async storeVector(key, embedding, metadata = {}) {
    if (!this.initialized) {
      throw new Error('AgentDB backend not initialized');
    }

    try {
      await this.db.add({
        id: key,
        vector: embedding,
        metadata: {
          ...metadata,
          storedAt: Date.now()
        }
      });

      console.error(
        `[${new Date().toISOString()}] DEBUG [agentdb-backend] Stored vector: ${key}`
      );
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] ERROR [agentdb-backend] Failed to store vector ${key}: ${error.message}`
      );
      throw error;
    }
  }

  /**
   * Search for similar vectors
   * @param {Array<number>} queryEmbedding - Query vector
   * @param {Object} options - Search options
   * @returns {Promise<Array>} Search results
   */
  async search(queryEmbedding, options = {}) {
    if (!this.initialized) {
      throw new Error('AgentDB backend not initialized');
    }

    const {
      k = 10,
      namespace,
      filter = {}
    } = options;

    try {
      // Add namespace to filter if provided
      const searchFilter = namespace ? { ...filter, namespace } : filter;

      const results = await this.db.search({
        vector: queryEmbedding,
        k,
        filter: searchFilter
      });

      console.error(
        `[${new Date().toISOString()}] DEBUG [agentdb-backend] Search returned ${results.length} results`
      );

      return results.map(result => ({
        id: result.id,
        similarity: result.score,
        metadata: result.metadata,
        value: result.value
      }));
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] ERROR [agentdb-backend] Search failed: ${error.message}`
      );
      throw error;
    }
  }

  /**
   * Retrieve a vector by key
   * @param {string} key - Vector identifier
   * @returns {Promise<Object|null>}
   */
  async retrieve(key) {
    if (!this.initialized) {
      throw new Error('AgentDB backend not initialized');
    }

    try {
      const result = await this.db.get(key);

      if (!result) {
        console.error(
          `[${new Date().toISOString()}] DEBUG [agentdb-backend] Vector not found: ${key}`
        );
        return null;
      }

      return {
        id: result.id,
        vector: result.vector,
        metadata: result.metadata
      };
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] ERROR [agentdb-backend] Retrieve failed for ${key}: ${error.message}`
      );
      throw error;
    }
  }

  /**
   * Delete a vector
   * @param {string} key - Vector identifier
   * @returns {Promise<void>}
   */
  async delete(key) {
    if (!this.initialized) {
      throw new Error('AgentDB backend not initialized');
    }

    try {
      await this.db.delete(key);

      console.error(
        `[${new Date().toISOString()}] DEBUG [agentdb-backend] Deleted vector: ${key}`
      );
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] ERROR [agentdb-backend] Delete failed for ${key}: ${error.message}`
      );
      throw error;
    }
  }

  /**
   * List vectors with optional filtering
   * @param {Object} options - List options
   * @returns {Promise<Array>}
   */
  async list(options = {}) {
    if (!this.initialized) {
      throw new Error('AgentDB backend not initialized');
    }

    const {
      filter = {},
      limit = 100,
      offset = 0
    } = options;

    try {
      const results = await this.db.list({
        filter,
        limit,
        offset
      });

      console.error(
        `[${new Date().toISOString()}] DEBUG [agentdb-backend] Listed ${results.length} vectors`
      );

      return results;
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] ERROR [agentdb-backend] List failed: ${error.message}`
      );
      throw error;
    }
  }

  /**
   * Get database statistics
   * @returns {Promise<Object>}
   */
  async getStats() {
    if (!this.initialized) {
      throw new Error('AgentDB backend not initialized');
    }

    try {
      const stats = await this.db.stats();

      return {
        vectorCount: stats.count,
        indexType: stats.indexType,
        quantization: stats.quantization,
        dimensions: stats.dimensions,
        hnswParams: stats.hnswParams
      };
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] ERROR [agentdb-backend] Get stats failed: ${error.message}`
      );
      throw error;
    }
  }

  /**
   * Optimize the database
   * @returns {Promise<void>}
   */
  async optimize() {
    if (!this.initialized) {
      throw new Error('AgentDB backend not initialized');
    }

    try {
      console.error(
        `[${new Date().toISOString()}] INFO [agentdb-backend] Starting optimization...`
      );

      await this.db.optimize();

      console.error(
        `[${new Date().toISOString()}] INFO [agentdb-backend] Optimization complete`
      );
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] ERROR [agentdb-backend] Optimization failed: ${error.message}`
      );
      throw error;
    }
  }

  /**
   * Clear all vectors
   * @returns {Promise<void>}
   */
  async clear() {
    if (!this.initialized) {
      throw new Error('AgentDB backend not initialized');
    }

    try {
      // Close and reinitialize
      await this.db.close();
      await this.initialize();

      console.error(
        `[${new Date().toISOString()}] INFO [agentdb-backend] Database cleared`
      );
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] ERROR [agentdb-backend] Clear failed: ${error.message}`
      );
      throw error;
    }
  }

  /**
   * Close database connection
   * @returns {Promise<void>}
   */
  async close() {
    if (!this.initialized) {
      return;
    }

    try {
      await this.db.close();
      this.initialized = false;

      console.error(
        `[${new Date().toISOString()}] INFO [agentdb-backend] Database closed`
      );
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] ERROR [agentdb-backend] Close failed: ${error.message}`
      );
      throw error;
    }
  }

  /**
   * Check if backend is initialized
   * @returns {boolean}
   */
  isInitialized() {
    return this.initialized;
  }
}

/**
 * Default export
 */
export default AgentDBBackend;
