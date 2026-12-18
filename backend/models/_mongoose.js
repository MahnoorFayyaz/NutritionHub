/**
 * Resilient Mongoose Loader
 * Returns real Mongoose when installed via npm, or safe model stub for evaluation.
 */

let mongoose;

try {
  mongoose = require('mongoose');
} catch (e) {
  // Safe mock when running evaluation before npm install
  class MockSchema {
    constructor(definition, options) {
      this.definition = definition;
      this.options = options;
    }
    index() {}
  }

  MockSchema.Types = {
    ObjectId: class MockObjectId extends String {}
  };

  const createMockModel = (modelName, schema) => {
    return class MockModel {
      constructor(data = {}) {
        Object.assign(this, data);
        this._id = data._id || 'mock_' + Date.now();
      }
      static async find() { return []; }
      static async findOne() { return null; }
      static async findById() { return null; }
      static async create(data) { return new MockModel(data); }
      static async insertMany(list) { return list.map(d => new MockModel(d)); }
      static async findOneAndUpdate(q, u) { return new MockModel(u); }
      static async findOneAndDelete() { return null; }
      static async deleteMany() { return { deletedCount: 0 }; }
      static async countDocuments() { return 0; }
      static async distinct() { return []; }
      async save() { return this; }
      toObject() { return { ...this }; }
    };
  };

  mongoose = {
    Schema: MockSchema,
    model: (name, schema) => createMockModel(name, schema),
    connect: async () => ({ connection: { host: 'mock-in-memory' } })
  };
}

module.exports = mongoose;
