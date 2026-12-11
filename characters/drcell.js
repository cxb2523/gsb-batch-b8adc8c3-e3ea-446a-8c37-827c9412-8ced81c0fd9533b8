registerSkill('cellRanged', {
  ai:'kite',                  
  init:(s)=>s.fireCD,
  cd:(f,s)=>({t:f.sk.t, total:s.fireCD}),
  badges:(s,L,T)=>[L('远程'+s.bulletDmg,'Ranged '+s.bulletDmg), L('掉血累计分裂','Splits on dmg taken'), L('分裂有上限','Capped splits')],
  tick(f, dt, s){              
    f.sk.t-=dt;
    if(f.sk.t<=0){
      const tg=f.nearestEnemy();
      if(tg){ const a=Math.atan2(tg.y-f.y,tg.x-f.x), sp=s.bulletSpeed||470;
        bullets.push({x:f.x,y:f.y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp,
          team:f.team, dmg:s.bulletDmg*f.dmgMult, life:2, speed:sp}); }
      f.sk.t=s.fireCD;
    }
  }
});

registerHero({ id:'drcell', color:'#3b5bdb', emblem:'cell', name:'细胞博士', src:'原创.哈利',
    size:'中', hp:'中', hpRaw:280, contact:'低', contactRaw:0, speed:'中', kiteDist:170,
    mechanic:'mitosis',                                        // 机制写在 mechanics/mitosis.js
    mechParams:{ splitFrac:0.20, maxSplits:4, cap:8, dieHp:2, repel:150 },
    skill:{type:'cellRanged', fireCD:0.9, bulletDmg:8, bulletSpeed:470},
    desc:'细胞博士：280血、远程消耗。整个菌落共享一份累计伤害——每累计掉 20% 初始血量，最饱满的细胞就对半分裂（总血守恒），最多分裂 4 次、同时在场不超过 8 个细胞；残血细胞不再分裂。谁把菌落总血磨完谁赢：AoE 一次打多个细胞清得快，单体输出得逐个点掉。',
    i18n:{name:'Dr. Cell', src:'Original by Harry',
    desc:'280 HP, ranged poke. The whole colony shares one damage pool: every 20% of max HP lost, the fattest cell splits in two (total HP conserved) — at most 4 splits, never more than 8 cells on the field, and nearly-dead cells stop splitting. AoE clears the colony fast; single-target damage has to pick cells off one by one.'} });
