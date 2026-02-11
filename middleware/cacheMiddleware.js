// const { PrismaClient } = require('@prisma/client');

// const prisma = new PrismaClient();
const prisma = require('../prisma/prisma');

const cache = new Map(); // In-memory cache

async function cacheMiddleware(params, next) {
    console.log('cacheMiddleware cacheMiddleware cacheMiddleware cacheMiddleware cacheMiddleware cacheMiddleware cacheMiddleware cacheMiddleware@@@@@@@@@@@@@@@@@@@@@@@@')
  const key = JSON.stringify(params); // Create a unique key based on the query

  // Check if the result is already cached
  if (cache.has(key)) {
    console.log(`Cache hit for key: ${key}`);
    return cache.get(key); // Return cached result if available
  }

  console.log(`Cache miss for key: ${key}`);
  const result = await next(params); // Execute the query

  // Store the result in cache
  cache.set(key, result);
  
  return result;
}

// Apply middleware globally
//prisma.$use(cacheMiddleware);
module.exports ={ prisma, cacheMiddleware };