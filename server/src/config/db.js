import mongoose from 'mongoose'

export async function connectDb(uri) {
  mongoose.set('strictQuery', true)
  await mongoose.connect(uri)
  // Make sure unique / TTL indexes exist.
  await mongoose.connection.syncIndexes?.()
  return mongoose.connection
}

export async function disconnectDb() {
  await mongoose.disconnect()
}
