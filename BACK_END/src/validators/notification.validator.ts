import { param, query } from "express-validator";

const NOTIFICATION_TYPES = [
  "order",
  "payment",
  "review",
  "chat",
  "account",
  "stock",
  "promotion",
];

export const notificationIdParamValidator = [
  param("id").isMongoId().withMessage("ID thông báo không hợp lệ"),
];

export const notificationQueryValidator = [
  query("page")
    .optional()
    .isInt({ min: 1 })
    .withMessage("page phải là số nguyên >= 1"),
  query("limit")
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage("limit từ 1 đến 100"),
  query("isRead")
    .optional()
    .isIn(["true", "false"])
    .withMessage("isRead phải là true hoặc false"),
  query("type")
    .optional()
    .isIn(NOTIFICATION_TYPES)
    .withMessage("Loại thông báo không hợp lệ"),
  query("search")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 100 })
    .withMessage("Từ khóa tìm kiếm tối đa 100 ký tự"),
];
