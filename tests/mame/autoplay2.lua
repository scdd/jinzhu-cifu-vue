local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/autoplay2.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local idata = cpu.spaces["idata"]
local xdata = cpu.spaces["xdata"]
local k1 = m.ioport.ports[":KEYS1"].fields
local start = m.ioport.ports[":KEYS2"].fields["Start (开始)"]
local coin = m.ioport.ports[":P3"].fields["Coin In (投币)"]
local bets = {"Bet 1","Bet 2","Bet 3","Bet 4","Bet 5","Bet 6","Bet 7","Bet 8"}
local fr=0
local function rolling()
  local a=xdata:read_u8(0x56); local b=xdata:read_u8(0x57)
  return a==b and (a>>4)==(a&0xF)
end
local coinTbl={}
for i=0,79 do coinTbl[300+i*20]=1; coinTbl[305+i*20]=0 end
local seq={}  -- 计划按键：{frame, fn}
local plan=0
local function schedule(base)
  local t=base
  for i,b in ipairs(bets) do
    seq[t]=function(v) k1[b]:set_value(v) end
    t=t+6
  end
  seq[t]=function(v) start:set_value(v) end
  return t+6
end
local nextStart=1200
emu.register_frame_done(function()
  fr=fr+1
  local cv=coinTbl[fr]; if cv~=nil then coin:set_value(cv) end
  local fn=seq[fr]; if fn then fn(1) end
  local fn0=seq[fr-6]
  if fn0 then
    -- 上一批按键的一个键在 6 帧后松开：直接全部松开更省事
  end
  if fr%6==0 then
    for _,b in ipairs(bets) do k1[b]:set_value(0) end
    start:set_value(0)
  end
  if fr%30==0 and fr>nextStart and rolling() then
    nextStart = schedule(fr+2)
  end
  if fr>1200 and fr%10==0 then
    out:write(string.format("%d %d %02X %d %02X %02X\n", fr,
      idata:read_u8(0x55), idata:read_u8(0x52), idata:read_u8(0x53),
      xdata:read_u8(0x56), xdata:read_u8(0x57)))
    if fr%400==0 then out:flush() end
  end
  if fr>16000 then out:close(); m:exit() end
end)
