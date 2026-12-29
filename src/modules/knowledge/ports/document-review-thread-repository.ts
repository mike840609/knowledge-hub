import type { ReviewThread, ReviewStatus, ReviewVisibility } from "../domain/document-review";
export type ContextThreadRef = Pick<ReviewThread, "id" | "documentId" | "createdAt">;

export interface DocumentReviewThreadRepository {
 insert(thread:ReviewThread):Promise<void>;
 findById(id:string):Promise<ReviewThread|null>;
 /** Many threads in few statements; missing ids are simply absent. */
 findByIds(ids:readonly string[]):Promise<ReviewThread[]>;
 lockById(id:string):Promise<ReviewThread|null>;
 findByCreationKey(documentId:string,authorId:string,key:string):Promise<ReviewThread|null>;
 /** Lightweight references for a context selection. Load anchors and replies in bounded batches. */
 listVisibleReferences(documentIds: readonly string[]): Promise<ContextThreadRef[]>;
 listByDocument(documentId:string):Promise<ReviewThread[]>;
 countVisibleByDocument(documentId:string):Promise<number>;
 countVisibleOpenByCreator(documentId:string,creatorId:string):Promise<number>;
 setVisibility(id:string,visibility:ReviewVisibility,actorId:string,at:Date,reason:string|null):Promise<void>;
 setResolution(id:string,status:ReviewStatus,actorId:string,at:Date):Promise<void>;
}
