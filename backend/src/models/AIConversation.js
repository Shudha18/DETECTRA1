const mongoose = require('mongoose');

const AIMessageSchema = new mongoose.Schema({
  role: { type: String, enum: ['user', 'assistant', 'system'], required: true },
  content: { type: String, required: true },
  sources: [{
    sourceType: String,
    sourceId: mongoose.Schema.Types.ObjectId,
    title: String,
    score: Number,
  }],
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const AIConversationSchema = new mongoose.Schema({
  conversationId: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', index: true },
  title: { type: String, default: 'New Conversation' },
  messages: [AIMessageSchema],
  isActive: { type: Boolean, default: true },
  lastMessageAt: { type: Date, default: Date.now },
}, { timestamps: true });

AIConversationSchema.index({ userId: 1, caseId: 1 });
AIConversationSchema.index({ userId: 1, isActive: 1 });

module.exports = mongoose.model('AIConversation', AIConversationSchema);
