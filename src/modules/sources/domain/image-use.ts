import { DomainError } from "@/shared/domain/errors";

/** A use of an image is written down at most this often (image storage design §3) ... */
export const USE_NOTED_HOURS = 12;
/** ... so one without a use in this many days has not been used for 30. */
export const UNUSED_DAYS = 31;

/** Whether some text still mentions the images is not known. Then nobody may delete them. */
export class ImageCheckTimeoutError extends DomainError {
  constructor() {
    super("IMAGE_CHECK_TIMEOUT", "Looking for these images in every text took too long. Nothing was deleted.");
    this.name = "ImageCheckTimeoutError";
  }
}
