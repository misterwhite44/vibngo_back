/**
 * Événements inter-services, sur un Redis Stream de redis-core (doc/services/microservices.md :
 * « Identity ┄┄▶ Travel : user.deleted »). Un stream garde les messages tant qu'un groupe de
 * consommateurs ne les a pas acquittés : un service arrêté rattrape les événements au redémarrage.
 */
export const EventStreams = {
  userDeleted: 'events:user.deleted',
};

export interface UserDeletedEvent {
  userId: string;
  deletedAt: string;
}
