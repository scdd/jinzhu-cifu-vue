local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/disp.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local xdata = cpu.spaces["xdata"]
local coin = m.ioport.ports[":P3"].fields["Coin In (投币)"]
local function row(tag)
  local function s(a,n) local t={} for i=0,n-1 do t[#t+1]=string.format("%02X",xdata:read_u8(a+i)) end return table.concat(t," ") end
  out:write(tag.."\n  30:"..s(0x30,8).."\n  40:"..s(0x40,8).."\n  50:"..s(0x50,8).."\n")
  out:flush()
end
local fr=0
emu.register_frame_done(function()
  fr=fr+1
  if fr==240 then row("boot") end
  if fr==300 then coin:set_value(1) end
  if fr==306 then coin:set_value(0) end
  if fr==380 then row("coin1") end
  if fr>=420 and fr<460 and (fr-420)%20==0 then coin:set_value(1) end
  if fr>=426 and fr<466 and (fr-420)%20==6 then coin:set_value(0) end
  if fr==600 then row("coin3") end
  if fr>640 then out:close(); m:exit() end
end)
