use laravel::event::Event;

#[derive(Event)]
pub struct ExampleEvent {
    pub id: u64,
}

/// Votes changed: the idea's own page and the dashboard refresh their live props. Published right away
/// (`immediately`) so the demo needs no queue worker, only `reverb:start`.
#[derive(Event)]
#[event(broadcast(public = "ideas", public = "ideas.{idea_id}", immediately))]
pub struct IdeaVoted {
    pub idea_id: i64,
}
