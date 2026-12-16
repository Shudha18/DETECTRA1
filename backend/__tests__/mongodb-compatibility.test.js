const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.setTimeout(60000);

test('MongoDB connection inside Jest', async () => {
    let mongo;

    try {
        mongo = await MongoMemoryServer.create();

        await mongoose.connect(mongo.getUri(), {
            serverSelectionTimeoutMS: 10000
        });

        const result = await mongoose.connection.db.admin().ping();

        expect(result.ok).toBe(1);

        console.log('MongoDB connection successful inside Jest');
    } finally {
        await mongoose.disconnect();
        if (mongo) await mongo.stop();
    }
});
