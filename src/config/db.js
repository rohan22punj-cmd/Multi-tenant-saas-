/**
 * Connects to MongoDB with Mongoose.
 * Features: Retry on initial connection, serverSelectionTimeout, and pool size config.
 */

import mongoose from 'mongoose';
import env from './env.js';

const connectDB = async (retries = 5) => {
  const options = {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: env.maxPoolSize,
    autoIndex: env.nodeEnv === 'development', // Index creation managed by sync-indexes.js in production
  };

  while (retries) {
    try {
      const conn = await mongoose.connect(env.mongodbUri, options);
      console.log(`MongoDB connected: ${conn.connection.host}`);
      return conn;
    } catch (err) {
      console.error(`MongoDB connection failed, retrying... (${retries} attempts left)`);
      retries -= 1;
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
  throw new Error('Could not connect to MongoDB after multiple retries');
};

export default connectDB;
