// Module Scope
// 本文件是 mongoose-auto-increment 的本地 fork，已适配 mongoose 8（回调 API 已移除，统一 Promise/async）
var mongoose = require('mongoose'),
  extend = require('extend'),
  counterSchema,
  IdentityCounter;

// Initialize plugin by creating counter collection in database.
exports.initialize = function () {
  try {
    IdentityCounter = mongoose.model('IdentityCounter');
  } catch (ex) {
    if (ex.name === 'MissingSchemaError') {
      // Create new counter schema.
      counterSchema = new mongoose.Schema({
        model: { type: String, required: true },
        field: { type: String, required: true },
        count: { type: Number, default: 0 }
      });

      // Create a unique index using the "field" and "model" fields.
      counterSchema.index({ field: 1, model: 1 }, { unique: true });

      // Create model using new schema.
      IdentityCounter = mongoose.model('IdentityCounter', counterSchema);
    } else
      throw ex;
  }
};

// The function to use when invoking the plugin on a custom schema.
exports.plugin = function (schema, options) {

  // If we don't have reference to the counterSchema or the IdentityCounter model then the plugin was most likely not
  // initialized properly so throw an error.
  if (!counterSchema || !IdentityCounter) throw new Error("mongoose-auto-increment has not been initialized");

  // Default settings and plugin scope variables.
  var settings = {
    model: null, // The model to configure the plugin for.
    field: '_id', // The field the plugin should track.
    startAt: 0, // The number the count should start at.
    incrementBy: 1, // The number by which to increment the count each time.
    unique: true // Should we create a unique index for the field
  };

  switch (typeof (options)) {
    // If string, the user chose to pass in just the model name.
    case 'string':
      settings.model = options;
      break;
    // If object, the user passed in a hash of options.
    case 'object':
      extend(settings, options);
      break;
  }

  if (settings.model == null)
    throw new Error("model must be set");

  // Add properties for field in schema.
  var fields = {};
  fields[settings.field] = {
    type: Number,
    required: true
  };
  if (settings.field !== '_id')
    fields[settings.field].unique = settings.unique;
  schema.add(fields);

  // 查找当前模型的计数器记录，不存在则初始化一条（startAt - incrementBy 保证首个自增值等于 startAt）。
  // 用共享 Promise 消除"插件初始化"与"首次 save"之间的竞态，替代旧版轮询 ready 标志的实现。
  var initPromise = null;
  var ensureCounter = function () {
    if (!initPromise) {
      initPromise = (async function () {
        let counter = await IdentityCounter.findOne({ model: settings.model, field: settings.field });
        if (!counter) {
          counter = new IdentityCounter({ model: settings.model, field: settings.field, count: settings.startAt - settings.incrementBy });
          await counter.save();
        }
      })();
    }
    return initPromise;
  };

  // Declare a function to get the next counter for the model/schema.
  var nextCount = function () {
    return IdentityCounter.findOne({
      model: settings.model,
      field: settings.field
    }).then(counter => counter === null ? settings.startAt : counter.count + settings.incrementBy);
  };
  // Add nextCount as both a method on documents and a static on the schema for convenience.
  schema.method('nextCount', nextCount);
  schema.static('nextCount', nextCount);

  // Declare a function to reset counter at the start value - increment value.
  var resetCount = function () {
    return IdentityCounter.findOneAndUpdate(
      { model: settings.model, field: settings.field },
      { count: settings.startAt - settings.incrementBy },
      { returnDocument: 'after' }
    ).then(() => settings.startAt);
  };
  // Add resetCount as both a method on documents and a static on the schema for convenience.
  schema.method('resetCount', resetCount);
  schema.static('resetCount', resetCount);

  // Every time documents in this schema are saved, run this logic.
  // 注意：mongoose 6+ 中 validation 先于 pre('save') 执行，自增 _id 必须在 pre('validate') 中生成，
  // 否则 _id required 校验会在自增之前触发失败。
  schema.pre('validate', async function () {
    // Get reference to the document being saved.
    var doc = this;

    // Only do this if it is a new document (see http://mongoosejs.com/docs/api.html#document_Document-isNew)
    if (!doc.isNew) return;

    // 确保计数器记录已初始化，避免首次保存时 findOneAndUpdate 返回 null
    await ensureCounter();

    // check that a number has already been provided, and update the counter to that number if it is
    // greater than the current count
    if (typeof doc[settings.field] === 'number') {
      await IdentityCounter.findOneAndUpdate(
        // IdentityCounter documents are identified by the model and field that the plugin was invoked for.
        // Check also that count is less than field value.
        { model: settings.model, field: settings.field, count: { $lt: doc[settings.field] } },
        // Change the count of the value found to the new field value.
        { count: doc[settings.field] }
      );
    } else {
      // Find the counter collection entry for this model and field and update it.
      // $inc the count by `incrementBy`, then set the document's field to the incremented counter.
      let counter = await IdentityCounter.findOneAndUpdate(
        { model: settings.model, field: settings.field },
        { $inc: { count: settings.incrementBy } },
        { returnDocument: 'after' }
      );
      doc[settings.field] = counter.count;
    }
  });
};
