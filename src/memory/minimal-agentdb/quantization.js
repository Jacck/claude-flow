/**
 * Quantization Utilities for Vector Compression
 *
 * Provides various quantization methods to reduce memory usage:
 * - Scalar Quantization: 2-4x reduction, ~99% accuracy
 * - Binary Quantization: 32x reduction, ~95% accuracy
 * - Product Quantization: 4-32x reduction, ~97% accuracy (complex)
 *
 * @module quantization
 */

/**
 * Scalar quantization - scale vectors to fixed range
 * @param {number[]} vector - Input vector
 * @param {Object} options - Quantization options
 * @returns {Object} { quantized, scale, offset }
 */
export function scalarQuantize(vector, options = {}) {
  const { bits = 8, preserveRange = true } = options;

  // Find min and max
  let min = Infinity;
  let max = -Infinity;
  for (const v of vector) {
    if (v < min) min = v;
    if (v > max) max = v;
  }

  // Calculate scale and offset
  const range = max - min;
  const maxValue = (1 << bits) - 1; // 2^bits - 1
  const scale = range > 0 ? maxValue / range : 1;
  const offset = preserveRange ? min : 0;

  // Quantize
  const quantized = new Array(vector.length);
  for (let i = 0; i < vector.length; i++) {
    const scaled = (vector[i] - offset) * scale;
    quantized[i] = Math.round(Math.max(0, Math.min(maxValue, scaled)));
  }

  return {
    quantized,
    scale,
    offset,
    bits
  };
}

/**
 * Scalar dequantization - restore original range
 * @param {number[]} quantized - Quantized vector
 * @param {Object} params - { scale, offset, bits }
 * @returns {number[]} Dequantized vector
 */
export function scalarDequantize(quantized, params) {
  const { scale, offset } = params;

  const dequantized = new Array(quantized.length);
  for (let i = 0; i < quantized.length; i++) {
    dequantized[i] = (quantized[i] / scale) + offset;
  }

  return dequantized;
}

/**
 * Binary quantization - convert to sign bits
 * @param {number[]} vector - Input vector
 * @returns {Object} { binary, magnitude }
 */
export function binaryQuantize(vector) {
  const binary = new Array(vector.length);
  let magnitude = 0;

  for (let i = 0; i < vector.length; i++) {
    binary[i] = vector[i] >= 0 ? 1 : -1;
    magnitude += Math.abs(vector[i]);
  }

  magnitude /= vector.length; // Average magnitude

  return {
    binary,
    magnitude
  };
}

/**
 * Binary dequantization - restore from sign bits
 * @param {number[]} binary - Binary vector (-1 or 1)
 * @param {number} magnitude - Average magnitude
 * @returns {number[]} Approximate original vector
 */
export function binaryDequantize(binary, magnitude) {
  return binary.map(bit => bit * magnitude);
}

/**
 * Product quantization - codebook-based compression
 * Note: This is a simplified implementation. Full PQ is more complex.
 *
 * @param {number[]} vector - Input vector
 * @param {Object} options - { subvectorSize, numCentroids }
 * @returns {Object} { codes, codebook }
 */
export function productQuantize(vector, options = {}) {
  const { subvectorSize = 8, numCentroids = 256 } = options;

  if (vector.length % subvectorSize !== 0) {
    throw new Error(`Vector length must be divisible by subvector size`);
  }

  const numSubvectors = vector.length / subvectorSize;
  const codes = new Array(numSubvectors);
  const codebook = new Array(numSubvectors);

  // Split into subvectors and quantize each
  for (let i = 0; i < numSubvectors; i++) {
    const start = i * subvectorSize;
    const end = start + subvectorSize;
    const subvector = vector.slice(start, end);

    // For simplicity, use k-means with k=1 (just store centroid)
    // Real PQ would train k-means with k=numCentroids
    const centroid = computeMean(subvector);

    codes[i] = 0; // Index in codebook (always 0 in this simple version)
    codebook[i] = [centroid]; // Codebook for this subvector
  }

  return {
    codes,
    codebook,
    subvectorSize,
    numCentroids
  };
}

/**
 * Product dequantization - restore from codes
 * @param {number[]} codes - Quantization codes
 * @param {Array} codebook - Codebook per subvector
 * @param {number} subvectorSize - Size of each subvector
 * @returns {number[]} Approximate original vector
 */
export function productDequantize(codes, codebook, subvectorSize) {
  const vector = [];

  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    const centroid = codebook[i][code];

    // Reconstruct subvector from centroid
    for (let j = 0; j < subvectorSize; j++) {
      vector.push(centroid);
    }
  }

  return vector;
}

/**
 * Compute mean of array
 * @private
 */
function computeMean(arr) {
  return arr.reduce((sum, val) => sum + val, 0) / arr.length;
}

/**
 * Compute L2 distance between two vectors
 * @param {number[]} a - Vector A
 * @param {number[]} b - Vector B
 * @returns {number} L2 distance
 */
export function l2Distance(a, b) {
  if (a.length !== b.length) {
    throw new Error('Vectors must have same length');
  }

  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }

  return Math.sqrt(sum);
}

/**
 * Compute cosine similarity between two vectors
 * @param {number[]} a - Vector A
 * @param {number[]} b - Vector B
 * @returns {number} Cosine similarity (0 to 1)
 */
export function cosineSimilarity(a, b) {
  if (a.length !== b.length) {
    throw new Error('Vectors must have same length');
  }

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  normA = Math.sqrt(normA);
  normB = Math.sqrt(normB);

  if (normA === 0 || normB === 0) {
    return 0;
  }

  return dotProduct / (normA * normB);
}

/**
 * Normalize vector to unit length
 * @param {number[]} vector - Input vector
 * @returns {number[]} Normalized vector
 */
export function normalize(vector) {
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));

  if (norm === 0) {
    return vector.slice(); // Return copy
  }

  return vector.map(v => v / norm);
}

/**
 * Auto-select best quantization method based on vector properties
 * @param {number[]} vector - Input vector
 * @param {Object} options - { targetMemoryReduction, preserveAccuracy }
 * @returns {string} Recommended quantization: 'scalar', 'binary', or 'product'
 */
export function selectQuantization(vector, options = {}) {
  const {
    targetMemoryReduction = 4, // 4x reduction by default
    preserveAccuracy = 0.95 // 95% accuracy target
  } = options;

  // Analyze vector properties
  const sparsity = computeSparsity(vector);
  const variance = computeVariance(vector);

  // Decision logic
  if (targetMemoryReduction >= 16 && preserveAccuracy < 0.96) {
    return 'binary'; // Very high compression, lower accuracy ok
  } else if (targetMemoryReduction >= 8 && variance > 0.5) {
    return 'product'; // Good compression, moderate accuracy
  } else {
    return 'scalar'; // Best accuracy, moderate compression
  }
}

/**
 * Compute sparsity (fraction of near-zero values)
 * @private
 */
function computeSparsity(vector, threshold = 0.01) {
  let nearZero = 0;
  for (const v of vector) {
    if (Math.abs(v) < threshold) {
      nearZero++;
    }
  }
  return nearZero / vector.length;
}

/**
 * Compute variance
 * @private
 */
function computeVariance(vector) {
  const mean = computeMean(vector);
  let sumSquares = 0;

  for (const v of vector) {
    const diff = v - mean;
    sumSquares += diff * diff;
  }

  return sumSquares / vector.length;
}

/**
 * Export all quantization methods
 */
export default {
  scalarQuantize,
  scalarDequantize,
  binaryQuantize,
  binaryDequantize,
  productQuantize,
  productDequantize,
  l2Distance,
  cosineSimilarity,
  normalize,
  selectQuantization
};
