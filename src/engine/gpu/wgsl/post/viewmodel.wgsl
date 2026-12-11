
fn isViewmodel(g: vec2f) -> bool { return tVmDepthAt(g) < 1.0; }
fn linZ(d: f32) -> f32 { return (u.misc.y * u.misc.z) / (u.misc.z - d * (u.misc.z - u.misc.y)); }
